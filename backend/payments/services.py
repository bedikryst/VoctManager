# payments/services.py
# ==========================================
# Axepta BNP Paribas Payment Integration — Service Layer,
# plus the collection figure the public vault prints
# ==========================================
#
# SECURITY NOTE — webhook signature scheme:
# Axepta API v1.0.2 specifies a "secret-suffix" MAC — sha256(raw_body + MAC_KEY)
# — and NOT standard HMAC. This was verified against the official documentation:
# the construction in `handle_webhook` is intentional and contract-correct, not
# an oversight. The MAC_KEY is delivered as a plain-text string, hence the
# `.encode('utf-8')`. The comparison uses `hmac.compare_digest` to stay
# constant-time and remove the timing side-channel a naive `!=` would expose.
# ==========================================
import hashlib
import hmac
import json
import logging
import re
from dataclasses import dataclass
from datetime import datetime
from decimal import ROUND_DOWN, Decimal
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import requests
from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Count, Max, Sum

from notifications.email_service import EmailDispatcherService, EmailType

from .models import (
    CollectionSettings,
    Donation,
    DonationCurrency,
    DonationStatus,
    OfflineTally,
    OfflineTallyRevision,
    OfflineTallySource,
    PatronLead,
)

logger = logging.getLogger(__name__)

# Network budget for the outbound gateway call: (connect timeout, read timeout) in seconds.
# Kept short — this call sits in the request path of InitiateDonationView.
_AXEPTA_TIMEOUT = (5, 8)

# Webhook payment statuses (compared lower-cased) that terminate a donation as
# FAILED. Confirmed against Axepta API v1.0.2; extend here if new strings appear.
_FAILURE_STATUSES = frozenset({'rejected', 'cancelled'})

# The hosted payment page speaks two languages and carries the choice in its own
# URL (`paywall.axepta.pl/<lang>/pay/<id>`). French is not one of them, so a
# French reader is handed the English page rather than a Polish one — which is
# also what the gateway does by DEFAULT to everybody, Polish donors included.
_GATEWAY_LANGUAGE = {'pl': 'pl', 'en': 'en', 'fr': 'en'}
_DEFAULT_GATEWAY_LANGUAGE = 'pl'

# `/<lang>/pay/<id>` — the shape the rewrite is allowed to touch, and nothing
# else. A gateway that changes its URL shape must leave the link working, so an
# unrecognised path is returned untouched rather than rebuilt on a guess.
_PAYWALL_PATH = re.compile(r'^/(?P<lang>[a-z]{2})/pay/(?P<rest>.+)$')


# --- Domain Exceptions -------------------------------------------------------
class PaymentsDomainException(Exception):
    """Base class for all recoverable payment-domain errors."""


class PaymentGatewayError(PaymentsDomainException):
    """The Axepta gateway was unreachable or returned an unusable response."""


class InvalidWebhookSignatureError(PaymentsDomainException):
    """The webhook signature header failed cryptographic verification."""


class WebhookPayloadError(PaymentsDomainException):
    """The webhook body was missing, malformed, or structurally invalid."""


class DonationNotFoundError(PaymentsDomainException):
    """No local Donation matches the orderId supplied by the gateway."""


class WebhookAmountMismatchError(PaymentsDomainException):
    """The gateway-reported settled amount/currency does not match our record."""


class AxeptaPaymentService:
    """
    Encapsulates every interaction with the Axepta BNP Paribas REST API.
    Views must go through this layer; they never talk to `requests` or to the
    crypto primitives directly.
    """

    @staticmethod
    def _build_return_url(donation_id, base_url: str, return_to: str) -> str:
        """
        The URL the gateway sends the donor back to. The configured URL
        (`AXEPTA_RETURN_URL` or `AXEPTA_FAILURE_RETURN_URL`) gives the origin and
        the query that names the outcome (`?donated=success|failure`); the page
        the donor gave from (`return_to`, one of `DONATION_RETURN_PATHS`) gives
        the path and its anchor; the donation id is merged into the query rather
        than concatenated, so a configured query survives.
        """
        base = urlsplit(base_url)
        page = urlsplit(return_to)
        query = dict(parse_qsl(base.query))
        query['donation'] = str(donation_id)
        return urlunsplit(
            (base.scheme, base.netloc, page.path, urlencode(query), page.fragment)
        )

    @staticmethod
    def _localize_payment_link(url: str, locale: str) -> str:
        """
        Points the hosted payment page at the donor's own language.

        The gateway carries the choice in the URL it hands back
        (`paywall.axepta.pl/pl/pay/<id>`), and there is no request field that
        sets it — so the segment is rewritten here, on a link the gateway itself
        produced. Only the exact `/<lang>/pay/<rest>` shape is touched: a URL
        that does not match is returned unchanged, because a donor who reaches
        no payment page at all is a worse outcome than one who reads English.
        """
        parts = urlsplit(url)
        match = _PAYWALL_PATH.match(parts.path)
        language = _GATEWAY_LANGUAGE.get(locale, _DEFAULT_GATEWAY_LANGUAGE)
        if match is None:
            logger.warning(
                "Axepta payment link has an unfamiliar path (%s); left as it came.", parts.path
            )
            return url
        if match.group('lang') == language:
            return url
        return urlunsplit(
            (
                parts.scheme,
                parts.netloc,
                f"/{language}/pay/{match.group('rest')}",
                parts.query,
                parts.fragment,
            )
        )

    @staticmethod
    def create_payment_link(
        donation: Donation, locale: str = 'pl', return_to: str = '/'
    ) -> str:
        """
        Registers `donation` with Axepta and returns the hosted payment-page URL,
        pointed at `locale`'s language where the gateway has one. Both return
        URLs lead back to `return_to`, the page the donor gave from.

        Currency and amount are taken straight from the `donation` row — the
        amount is converted to the gateway's integer minor-unit convention via
        `Donation.get_amount_in_minor_units()`. Raises `PaymentGatewayError` on
        any transport or contract failure; the caller turns that into an HTTP
        response.
        """
        url = (
            f"{settings.AXEPTA_API_URL.rstrip('/')}"
            f"/merchant/{settings.AXEPTA_MERCHANT_ID}/payment-link"
        )
        headers = {'Authorization': f'Bearer {settings.AXEPTA_TOKEN}'}
        success_url = AxeptaPaymentService._build_return_url(
            donation.id, settings.AXEPTA_RETURN_URL, return_to
        )
        failure_url = AxeptaPaymentService._build_return_url(
            donation.id, settings.AXEPTA_FAILURE_RETURN_URL, return_to
        )
        # The donor form only collects an email; its local-part is forwarded as
        # `firstName` purely so transactions are distinguishable in Axepta's
        # dashboard. A dedicated name field on the form would supersede this.
        # customer_first_name = donation.email.split('@', 1)[0][:64] or 'Darczyńca'
        customer: dict[str, str] = {
            'firstName': 'Darczynca',
            'lastName': 'VoctFoundation',
            'email': donation.email,
        }

        # `customer.locale` (pl|en) sets the language of the mail Axepta sends
        # about a payment having started; without it the default is Polish for a
        # PLN transaction whoever the donor is. It is documented on the
        # `transaction` schema and NOT on `payment-link`, which is the one this
        # call uses — so it ships behind a switch, off by default: a value the
        # gateway refuses here fails the donation outright, and a foreign-language
        # notice is not worth that. The switch was tried on production in 2026-09
        # and the gateway accepted 'pl' while refusing every EN/FR donation, so it
        # stays off. Any retrial must be made FROM EACH LOCALE — a Polish donation
        # proves nothing about the only value the field exists to send.
        if settings.AXEPTA_SEND_CUSTOMER_LOCALE:
            customer['locale'] = _GATEWAY_LANGUAGE.get(locale, _DEFAULT_GATEWAY_LANGUAGE)

        payload: dict[str, object] = {
            'serviceId': settings.AXEPTA_SERVICE_ID,
            'amount': donation.get_amount_in_minor_units(),
            'currency': donation.currency,
            'orderId': str(donation.id),
            'title': 'Darowizna na cele statutowe VoctFoundation',
            'successReturnUrl': success_url,
            'failureReturnUrl': failure_url,
            # A neutral / abandoned return also lands on the failure surface, so
            # the donor sees the retry path, not a thank-you they didn't earn.
            'returnUrl': failure_url,
            'customer': customer,
        }

        try:
            response = requests.post(
                url, json=payload, headers=headers, timeout=_AXEPTA_TIMEOUT
            )
            response.raise_for_status()
        except requests.RequestException as exc:
            # The gateway's own rejection text is the ONLY place the reason for a
            # refused payment-link is ever stated — `PaymentGatewayError` reaches
            # the donor as one generic sentence, so a body lost here is a payment
            # nobody can explain. A transport failure carries no response; there
            # `str(exc)` stands in. Truncated because a log line is not a dump,
            # and the payload is never logged: it carries the donor's e-mail.
            gateway_response = exc.response
            detail = (
                f"HTTP {gateway_response.status_code} {gateway_response.text[:500]}"
                if gateway_response is not None
                else str(exc)
            )
            logger.error(
                "Axepta payment-link request failed for donation %s: %s", donation.id, detail
            )
            raise PaymentGatewayError("Could not reach the payment gateway.") from exc

        try:
            body = response.json()
            payment_url = body['data']['paymentLink']['url']
        except (ValueError, KeyError, TypeError) as exc:
            logger.error(
                "Axepta payment-link response malformed for donation %s: %.500s",
                donation.id, response.text,
            )
            raise PaymentGatewayError("Unexpected response from the payment gateway.") from exc

        logger.info("Axepta payment link created for donation %s.", donation.id)
        return AxeptaPaymentService._localize_payment_link(payment_url, locale)

    @staticmethod
    def _extract_signature(signature_header: str) -> str:
        """
        Pulls the `signature` token out of the X-Axepta-Signature header.

        Expected shape:
            merchantid=...;serviceid=...;signature=...;alg=sha256
        """
        if not signature_header:
            raise InvalidWebhookSignatureError("Missing X-Axepta-Signature header.")

        parts: dict[str, str] = {}
        for segment in signature_header.split(';'):
            key, sep, value = segment.partition('=')
            if sep:
                parts[key.strip().lower()] = value.strip()

        signature = parts.get('signature')
        if not signature:
            raise InvalidWebhookSignatureError("Signature token absent from header.")

        algorithm = parts.get('alg', 'sha256').lower()
        if algorithm != 'sha256':
            raise InvalidWebhookSignatureError(
                f"Unsupported signature algorithm: {algorithm}."
            )

        return signature

    @staticmethod
    def _assert_amount_matches(donation: Donation, payment: dict) -> None:
        """
        Defence-in-depth before recording money as received: the gateway-reported
        amount and currency must match what we registered. If the webhook omits
        these fields entirely, verification is skipped with a warning rather than
        blocking an otherwise valid settlement.
        """
        reported_amount = payment.get('amount')
        reported_currency = payment.get('currency')
        if reported_amount is None or reported_currency is None:
            logger.warning(
                "Axepta webhook for donation %s omitted amount/currency; "
                "settling without amount verification.", donation.id,
            )
            return

        try:
            reported_minor = int(reported_amount)
        except (TypeError, ValueError) as exc:
            logger.error(
                "Axepta webhook for donation %s carried non-numeric amount %r.",
                donation.id, reported_amount,
            )
            raise WebhookAmountMismatchError(
                f"Non-numeric settled amount for donation {donation.id}."
            ) from exc

        expected_minor = donation.get_amount_in_minor_units()
        if (reported_minor != expected_minor
                or str(reported_currency).upper() != donation.currency):
            logger.error(
                "Axepta webhook amount mismatch for donation %s: "
                "reported %s %s, expected %s %s.",
                donation.id, reported_minor, reported_currency,
                expected_minor, donation.currency,
            )
            raise WebhookAmountMismatchError(
                f"Settled amount/currency does not match donation {donation.id}."
            )

    @staticmethod
    def handle_webhook(raw_body: bytes, signature_header: str) -> None:
        """
        Verifies and applies an Axepta status-change webhook.

        Steps: (1) extract the signature, (2) recompute it over the *exact*
        received bytes and compare in constant time, (3) parse the payload,
        (4) under a row lock, cross-check the settled amount and transition the
        matching Donation. Idempotent — the gateway retries deliveries, so
        re-settling is a safe no-op.

        Raises `InvalidWebhookSignatureError` / `WebhookPayloadError` /
        `DonationNotFoundError` / `WebhookAmountMismatchError`; the view decides
        whether each is acknowledged.
        """
        expected_signature = AxeptaPaymentService._extract_signature(signature_header)

        calculated_signature = hashlib.sha256(
            raw_body + settings.AXEPTA_MAC_KEY.encode('utf-8')
        ).hexdigest()

        if not hmac.compare_digest(calculated_signature, expected_signature):
            logger.warning("Axepta webhook rejected: signature mismatch.")
            raise InvalidWebhookSignatureError("Webhook signature verification failed.")

        try:
            event = json.loads(raw_body)
            payment = event['payment']
            order_id = payment['orderId']
            payment_status = str(payment['status']).lower()
        except (ValueError, KeyError, TypeError) as exc:
            logger.error("Axepta webhook payload malformed: %s", exc)
            raise WebhookPayloadError("Webhook body could not be parsed.") from exc

        with transaction.atomic():
            # `all_objects` (not `objects`): a soft-deleted donation that still
            # received money MUST stay resolvable, otherwise the payment is lost.
            try:
                donation = Donation.all_objects.select_for_update().get(id=order_id)
            except (Donation.DoesNotExist, ValidationError, ValueError) as exc:
                logger.error("Axepta webhook references unknown donation '%s'.", order_id)
                raise DonationNotFoundError(
                    f"No donation found for orderId {order_id}."
                ) from exc

            if donation.is_deleted:
                logger.error(
                    "Axepta webhook is settling a soft-deleted donation %s.", donation.id
                )

            update_fields: set[str] = set()

            # Opportunistically capture the gateway-side id when present; the
            # v1.0.2 webhook contract does not strictly guarantee this field.
            gateway_payment_id = payment.get('id') or payment.get('paymentId')
            if gateway_payment_id and donation.axepta_payment_id != gateway_payment_id:
                donation.axepta_payment_id = gateway_payment_id
                update_fields.add('axepta_payment_id')

            if donation.status == DonationStatus.SETTLED:
                # Terminal state — a completed payment is never overridden.
                logger.info(
                    "Axepta webhook for donation %s ignored: already settled.", donation.id
                )
            elif payment_status == 'settled':
                # Refuse to record money as received unless it reconciles.
                AxeptaPaymentService._assert_amount_matches(donation, payment)
                donation.status = DonationStatus.SETTLED
                update_fields.add('status')
                logger.info("Donation %s marked SETTLED via Axepta webhook.", donation.id)
            elif payment_status in _FAILURE_STATUSES:
                if donation.status != DonationStatus.FAILED:
                    donation.status = DonationStatus.FAILED
                    update_fields.add('status')
                    logger.info(
                        "Donation %s marked FAILED via Axepta webhook (status '%s').",
                        donation.id, payment_status,
                    )
                else:
                    logger.info(
                        "Axepta webhook for donation %s ignored: already failed.", donation.id
                    )
            else:
                # Any other lifecycle state is logged for observability without a
                # transition; extend `_FAILURE_STATUSES` (or add a branch) once
                # further Axepta status strings are confirmed against the docs.
                logger.info(
                    "Axepta webhook for donation %s carried status '%s' — no transition applied.",
                    donation.id, payment_status,
                )

            if update_fields:
                update_fields.add('updated_at')
                donation.save(update_fields=list(update_fields))


class PatronageService:
    """
    Patronage (mecenat) lead handling. Unlike `AxeptaPaymentService` this never
    talks to a payment gateway — patronage runs on a donor-controlled bank standing
    order. Its only side effect is an internal notification so the foundation knows
    to reach out.
    """

    @staticmethod
    def notify_foundation(lead: PatronLead) -> None:
        """
        Pings the foundation's inbox that a new patronage lead arrived. Deliberately
        content-free apart from the admin link: it carries no name or e-mail, so the
        lead's personal data never leaves the EU database and the e-mail provider
        processes none of it — the foundation reads the details in the Django admin.
        Raises on transport failure; the caller swallows it (the lead is already
        persisted).
        """
        # `lead` is taken (not its fields) so the call site reads naturally and a
        # future switch back to a detailed notification is a one-line change.
        logger.info("Patron lead %s captured; pinging foundation inbox.", lead.id)
        EmailDispatcherService.dispatch(
            recipient_email=settings.PATRON_NOTIFICATION_EMAIL,
            subject="Nowe zgłoszenie mecenasa",
            template_name='patron_lead_notification',
            # The lead's id is the only field carried: it addresses the admin row
            # without putting any personal datum in the message body.
            context={
                'admin_url': (
                    f"{settings.FRONTEND_URL}/admin/payments/patronlead/{lead.id}/change/"
                ),
            },
            fallback_language='pl',
            email_type=EmailType.OPERATIONAL,
        )


@dataclass(frozen=True)
class CollectionTotals:
    """A sum of money in whole PLN and the donors it came from."""
    raised: int
    donors: int

    def __add__(self, other: 'CollectionTotals') -> 'CollectionTotals':
        return CollectionTotals(self.raised + other.raised, self.donors + other.donors)


class CollectionService:
    """
    The public collection figure: SETTLED gateway donations, computed, plus one
    hand-kept running total per offline road (`OfflineTally`).

    Donor counts add across the two halves and across sources, so a person who
    gave by two roads counts twice, and EUR folds in at a static display rate.
    Both are presentation choices, not accounting.
    """

    @staticmethod
    def gateway_totals() -> CollectionTotals:
        """Sum and distinct-email donor count of SETTLED, non-deleted donations."""
        rows = (
            Donation.objects
            .filter(status=DonationStatus.SETTLED)
            .values('currency')
            .annotate(total=Sum('amount'), donors=Count('email', distinct=True))
        )
        eur_rate = Decimal(settings.DONATION_EUR_TO_PLN_RATE)
        raised = Decimal('0')
        donors = 0
        for row in rows:
            total = row['total'] or Decimal('0')
            if row['currency'] == DonationCurrency.EUR:
                total *= eur_rate
            raised += total
            donors += row['donors']
        return CollectionTotals(int(raised.quantize(Decimal('1'), rounding=ROUND_DOWN)), donors)

    @staticmethod
    def tallies() -> list[OfflineTally]:
        """Every source in declaration order; one nobody has saved yet is an unsaved zero row."""
        stored = {tally.source: tally for tally in OfflineTally.objects.select_related('updated_by')}
        return [stored.get(source) or OfflineTally(source=source) for source in OfflineTallySource.values]

    @staticmethod
    def offline_totals(tallies: list[OfflineTally]) -> CollectionTotals:
        return CollectionTotals(
            sum(tally.amount for tally in tallies),
            sum(tally.donors for tally in tallies),
        )

    @staticmethod
    def last_offline_edit() -> datetime | None:
        latest: datetime | None = OfflineTally.objects.aggregate(latest=Max('updated_at'))['latest']
        return latest

    @staticmethod
    def record_tally(*, source: str, amount: int, donors: int, user: Any) -> bool:
        """Writes one source's running total and its revision; False when nothing changed.

        A save that repeats the stored figure leaves no revision: the trail
        records changes to what the site prints, not presses of a button.
        """
        with transaction.atomic():
            tally, _created = OfflineTally.objects.select_for_update().get_or_create(source=source)
            if tally.amount == amount and tally.donors == donors:
                return False
            tally.amount = amount
            tally.donors = donors
            tally.updated_by = user
            tally.save()
            OfflineTallyRevision.objects.create(
                source=source, amount=amount, donors=donors, user=user,
            )
        logger.info(
            "Offline tally %s set to %s PLN / %s donors by user %s.",
            source, amount, donors, getattr(user, 'pk', None),
        )
        return True

    @staticmethod
    def update_settings(*, user: Any, changes: dict[str, Any]) -> bool:
        """Applies `goal` and/or `show_rail` from `changes`; False when nothing changed."""
        collection = CollectionSettings.load()
        dirty = [
            field for field in ('goal', 'show_rail')
            if field in changes and getattr(collection, field) != changes[field]
        ]
        if not dirty:
            return False
        for field in dirty:
            setattr(collection, field, changes[field])
        collection.updated_by = user
        collection.save()
        logger.info("Collection settings %s changed by user %s.", dirty, getattr(user, 'pk', None))
        return True
