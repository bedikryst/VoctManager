# payments/tests.py
# ==========================================
# Payments & Donations — endpoint tests
# ==========================================
import hashlib
import json
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from core.models import UserProfile

from .models import (
    CollectionSettings,
    Donation,
    DonationCurrency,
    DonationStatus,
    OfflineTally,
    OfflineTallyRevision,
    OfflineTallySource,
    PatronLead,
    PatronLeadStatus,
)
from .services import AxeptaPaymentService
from .tasks import (
    ARCHIVED_LEAD_RETENTION,
    DONATION_FAILURE_RETENTION,
    DORMANT_LEAD_RETENTION,
    expire_stale_pending_donations,
    purge_expired_patron_leads,
    purge_failed_donations,
)

User = get_user_model()


def _clear_collection() -> None:
    """Drops what migration 0005 seeds, so a test starts from an untouched collection."""
    OfflineTally.objects.all().delete()
    OfflineTallyRevision.objects.all().delete()
    CollectionSettings.objects.all().delete()


@override_settings(DONATION_GOAL_PLN=20000, DONATION_EUR_TO_PLN_RATE='4.00')
class DonationProgressViewTests(APITestCase):
    """
    The public progress aggregate must count ONLY settled, non-deleted donations,
    fold EUR in at the configured display rate, count donors by distinct email,
    and add the hand-kept offline tallies on top.
    """

    url = reverse('payments:donation-progress')

    def setUp(self):
        # The view caches its response for 60s — isolate every test.
        cache.clear()
        _clear_collection()

    @staticmethod
    def _donation(amount: str, *, status_: str = DonationStatus.SETTLED,
                  currency: str = DonationCurrency.PLN,
                  email: str = 'donor@example.com') -> Donation:
        return Donation.objects.create(
            email=email,
            amount=Decimal(amount),
            currency=currency,
            status=status_,
        )

    def test_empty_state_returns_zeroes_and_goal(self):
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data, {
            'raised': 0,
            'donors': 0,
            'goal': 20000,
            'currency': 'PLN',
            'showRail': False,
            'updatedAt': None,
        })

    def test_only_settled_donations_count(self):
        self._donation('100.00', email='a@example.com')
        self._donation('250.00', status_=DonationStatus.PENDING, email='b@example.com')
        self._donation('500.00', status_=DonationStatus.FAILED, email='c@example.com')

        response = self.client.get(self.url)
        self.assertEqual(response.data['raised'], 100)
        self.assertEqual(response.data['donors'], 1)

    def test_soft_deleted_donations_are_excluded(self):
        kept = self._donation('100.00', email='a@example.com')
        removed = self._donation('900.00', email='b@example.com')
        removed.delete()  # soft delete — Donation.objects no longer sees it

        response = self.client.get(self.url)
        self.assertEqual(response.data['raised'], int(kept.amount))
        self.assertEqual(response.data['donors'], 1)

    def test_eur_donations_fold_in_at_display_rate(self):
        self._donation('100.00', email='a@example.com')
        self._donation('50.00', currency=DonationCurrency.EUR, email='b@example.com')

        response = self.client.get(self.url)
        # 100 PLN + 50 EUR * 4.00 = 300 PLN
        self.assertEqual(response.data['raised'], 300)
        self.assertEqual(response.data['donors'], 2)

    def test_donors_are_counted_by_distinct_email(self):
        self._donation('100.00', email='same@example.com')
        self._donation('200.00', email='same@example.com')
        self._donation('50.00', email='other@example.com')

        response = self.client.get(self.url)
        self.assertEqual(response.data['raised'], 350)
        self.assertEqual(response.data['donors'], 2)

    def test_offline_tallies_add_to_the_gateway_sum(self):
        self._donation('100.00', email='a@example.com')
        OfflineTally.objects.create(source=OfflineTallySource.ZRZUTKA, amount=4000, donors=21)
        OfflineTally.objects.create(source=OfflineTallySource.BANK_TRANSFER, amount=500, donors=2)

        response = self.client.get(self.url)
        self.assertEqual(response.data['raised'], 4600)
        self.assertEqual(response.data['donors'], 24)
        self.assertIsNotNone(response.data['updatedAt'])

    def test_goal_and_rail_come_from_the_collection_settings(self):
        CollectionSettings.objects.create(goal=35000, show_rail=True)

        response = self.client.get(self.url)
        self.assertEqual(response.data['goal'], 35000)
        self.assertTrue(response.data['showRail'])

    def test_an_unset_goal_falls_back_to_the_deployment_default(self):
        CollectionSettings.objects.create(goal=None, show_rail=True)

        response = self.client.get(self.url)
        self.assertEqual(response.data['goal'], 20000)

    def test_the_public_read_never_creates_the_settings_row(self):
        self.client.get(self.url)
        self.assertFalse(CollectionSettings.objects.exists())


class CollectionSeedTests(TestCase):
    """Migration 0005 carries the json baseline over, dated when it was typed."""

    def test_the_zrzutka_row_holds_the_json_figure(self):
        tally = OfflineTally.objects.get(source=OfflineTallySource.ZRZUTKA)
        self.assertEqual((tally.amount, tally.donors), (4000, 21))
        self.assertEqual(tally.updated_at.date().isoformat(), '2026-05-11')

    def test_the_seed_leaves_one_revision_without_an_author(self):
        revision = OfflineTallyRevision.objects.get()
        self.assertEqual((revision.source, revision.amount, revision.donors), ('ZRZUTKA', 4000, 21))
        self.assertIsNone(revision.user)

    def test_the_rail_starts_on(self):
        self.assertTrue(CollectionSettings.load().show_rail)


@override_settings(DONATION_GOAL_PLN=28000, DONATION_EUR_TO_PLN_RATE='4.00')
class CollectionDeskViewTests(APITestCase):
    """The desk endpoint: staff only, partial writes, and a revision per real change."""

    url = reverse('payments:collection-desk')

    def setUp(self):
        _clear_collection()
        self.staff = self._user('staff@example.com', staff=True)

    @staticmethod
    def _user(email: str, *, staff: bool = False, site_copy_editor: bool = False):
        user = User.objects.create_user(
            username=email.split('@')[0], email=email, password='Xk9!vortex2026',
        )
        if site_copy_editor:
            profile, _created = UserProfile.objects.get_or_create(user=user)
            profile.can_edit_site_copy = True
            profile.site_copy_trusted_translator = True
            profile.save()
        if staff:
            user.is_staff = True
            user.save(update_fields=['is_staff'])
        return user

    def test_anonymous_is_refused(self):
        response = self.client.get(self.url)
        self.assertIn(
            response.status_code,
            (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN),
        )

    def test_a_site_copy_editor_without_staff_is_refused(self):
        self.client.force_authenticate(self._user('florent@example.com', site_copy_editor=True))
        response = self.client.patch(self.url, {'show_rail': True}, format='json')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertFalse(CollectionSettings.objects.exists())

    def test_read_lists_every_source_and_the_gateway_half(self):
        Donation.objects.create(
            email='a@example.com', amount=Decimal('150.00'), status=DonationStatus.SETTLED,
        )
        OfflineTally.objects.create(source=OfflineTallySource.ZRZUTKA, amount=4000, donors=21)
        self.client.force_authenticate(self.staff)

        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            [row['source'] for row in response.data['tallies']],
            ['ZRZUTKA', 'BANK_TRANSFER', 'OTHER'],
        )
        self.assertEqual(response.data['gateway'], {'raised': 150, 'donors': 1})
        self.assertEqual(response.data['total'], {'raised': 4150, 'donors': 22})
        self.assertIsNone(response.data['goal'])
        self.assertEqual(response.data['default_goal'], 28000)

    def test_a_save_writes_the_tally_and_one_revision(self):
        self.client.force_authenticate(self.staff)
        response = self.client.patch(
            self.url,
            {'tallies': [{'source': 'BANK_TRANSFER', 'amount': 1200, 'donors': 4}]},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        tally = OfflineTally.objects.get(source='BANK_TRANSFER')
        self.assertEqual((tally.amount, tally.donors, tally.updated_by), (1200, 4, self.staff))
        revision = OfflineTallyRevision.objects.get()
        self.assertEqual((revision.amount, revision.donors, revision.user), (1200, 4, self.staff))
        self.assertEqual(response.data['revisions'][0]['source'], 'BANK_TRANSFER')

    def test_saving_the_same_figure_leaves_no_revision(self):
        OfflineTally.objects.create(source=OfflineTallySource.ZRZUTKA, amount=4000, donors=21)
        self.client.force_authenticate(self.staff)
        self.client.patch(
            self.url,
            {'tallies': [{'source': 'ZRZUTKA', 'amount': 4000, 'donors': 21}]},
            format='json',
        )
        self.assertFalse(OfflineTallyRevision.objects.exists())

    def test_a_save_leaves_the_sources_it_does_not_name_alone(self):
        OfflineTally.objects.create(source=OfflineTallySource.ZRZUTKA, amount=4000, donors=21)
        self.client.force_authenticate(self.staff)
        self.client.patch(
            self.url,
            {'tallies': [{'source': 'OTHER', 'amount': 300, 'donors': 1}]},
            format='json',
        )
        zrzutka = OfflineTally.objects.get(source='ZRZUTKA')
        self.assertEqual((zrzutka.amount, zrzutka.donors), (4000, 21))

    def test_goal_and_rail_save_and_clear(self):
        self.client.force_authenticate(self.staff)
        response = self.client.patch(self.url, {'goal': 30000, 'show_rail': True}, format='json')
        self.assertEqual(response.data['goal'], 30000)
        self.assertTrue(response.data['show_rail'])

        response = self.client.patch(self.url, {'goal': None}, format='json')
        self.assertIsNone(response.data['goal'])
        self.assertTrue(response.data['show_rail'])
        self.assertEqual(CollectionSettings.load().updated_by, self.staff)

    def test_a_negative_figure_is_refused(self):
        self.client.force_authenticate(self.staff)
        response = self.client.patch(
            self.url,
            {'tallies': [{'source': 'ZRZUTKA', 'amount': -5, 'donors': 1}]},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(OfflineTally.objects.exists())

    def test_a_source_named_twice_is_refused(self):
        self.client.force_authenticate(self.staff)
        response = self.client.patch(
            self.url,
            {'tallies': [
                {'source': 'ZRZUTKA', 'amount': 1, 'donors': 1},
                {'source': 'ZRZUTKA', 'amount': 2, 'donors': 1},
            ]},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)


_TEST_MAC_KEY = 'unit-test-mac-key'


@override_settings(AXEPTA_MAC_KEY=_TEST_MAC_KEY, AXEPTA_WEBHOOK_ALLOWED_IPS=[])
class AxeptaWebhookSecurityTests(APITestCase):
    """
    The webhook is an unauthenticated, public money-mutating endpoint: its only
    trust anchor is the secret-suffix SHA-256 signature. These tests pin that
    contract — a forged/absent signature can never move a donation, a verified
    one settles/fails it exactly once, and amount reconciliation blocks
    tampered settlements.
    """

    url = reverse('payments:axepta-webhook')

    def _pending(self, amount='100.00', currency=DonationCurrency.PLN):
        return Donation.objects.create(
            email='donor@example.com', amount=Decimal(amount),
            currency=currency, status=DonationStatus.PENDING,
        )

    @staticmethod
    def _sign(raw_body: bytes) -> str:
        digest = hashlib.sha256(raw_body + _TEST_MAC_KEY.encode('utf-8')).hexdigest()
        return f'merchantid=m;serviceid=s;signature={digest};alg=sha256'

    def _post(self, payload: dict, *, signed: bool = True,
              signature: str | None = None, remote_addr: str | None = None):
        raw_body = json.dumps(payload).encode('utf-8')
        sig = signature if signature is not None else (self._sign(raw_body) if signed else None)
        headers = {'X-Axepta-Signature': sig} if sig is not None else {}
        if remote_addr is not None:
            return self.client.post(
                self.url, data=raw_body, content_type='application/json',
                headers=headers, REMOTE_ADDR=remote_addr,
            )
        return self.client.post(
            self.url, data=raw_body, content_type='application/json', headers=headers,
        )

    @staticmethod
    def _settled_payload(donation, *, status_str='settled', amount=None, currency=None):
        return {
            'payment': {
                'orderId': str(donation.id),
                'status': status_str,
                'amount': donation.get_amount_in_minor_units() if amount is None else amount,
                'currency': donation.currency if currency is None else currency,
                'id': 'axepta-pay-123',
            }
        }

    # --- signature gate ------------------------------------------------- #

    def test_valid_signature_settles_donation(self):
        donation = self._pending()
        resp = self._post(self._settled_payload(donation))
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        donation.refresh_from_db()
        self.assertEqual(donation.status, DonationStatus.SETTLED)
        self.assertEqual(donation.axepta_payment_id, 'axepta-pay-123')

    def test_forged_signature_is_rejected_and_donation_untouched(self):
        donation = self._pending()
        resp = self._post(
            self._settled_payload(donation),
            signature='signature=deadbeef;alg=sha256',
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        donation.refresh_from_db()
        self.assertEqual(donation.status, DonationStatus.PENDING)

    def test_missing_signature_header_is_rejected(self):
        donation = self._pending()
        resp = self._post(self._settled_payload(donation), signed=False)
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        donation.refresh_from_db()
        self.assertEqual(donation.status, DonationStatus.PENDING)

    def test_tampered_body_breaks_signature(self):
        """A signature valid for one body must not validate a different body."""
        donation = self._pending()
        good_sig = self._sign(json.dumps(self._settled_payload(donation)).encode('utf-8'))
        tampered = self._settled_payload(donation, amount=999999)
        resp = self._post(tampered, signature=good_sig)
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        donation.refresh_from_db()
        self.assertEqual(donation.status, DonationStatus.PENDING)

    # --- reconciliation ------------------------------------------------- #

    def test_amount_mismatch_is_acknowledged_but_not_settled(self):
        donation = self._pending('100.00')
        # Correctly signed, but the reported minor-units do not match our record.
        resp = self._post(self._settled_payload(donation, amount=5000))
        self.assertEqual(resp.status_code, status.HTTP_200_OK)  # ack to stop retries
        donation.refresh_from_db()
        self.assertEqual(donation.status, DonationStatus.PENDING)  # money NOT recorded

    def test_currency_mismatch_is_not_settled(self):
        donation = self._pending('100.00', currency=DonationCurrency.PLN)
        resp = self._post(self._settled_payload(donation, currency='EUR'))
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        donation.refresh_from_db()
        self.assertEqual(donation.status, DonationStatus.PENDING)

    # --- lifecycle ------------------------------------------------------ #

    def test_rejected_status_marks_failed(self):
        donation = self._pending()
        resp = self._post(self._settled_payload(donation, status_str='rejected'))
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        donation.refresh_from_db()
        self.assertEqual(donation.status, DonationStatus.FAILED)

    def test_settlement_is_idempotent(self):
        donation = self._pending()
        first = self._post(self._settled_payload(donation))
        second = self._post(self._settled_payload(donation))
        self.assertEqual(first.status_code, status.HTTP_200_OK)
        self.assertEqual(second.status_code, status.HTTP_200_OK)
        donation.refresh_from_db()
        self.assertEqual(donation.status, DonationStatus.SETTLED)

    def test_settled_donation_is_never_reverted_to_failed(self):
        donation = self._pending()
        self._post(self._settled_payload(donation))            # -> SETTLED
        self._post(self._settled_payload(donation, status_str='rejected'))
        donation.refresh_from_db()
        self.assertEqual(donation.status, DonationStatus.SETTLED)  # terminal

    def test_unknown_order_is_acknowledged_without_error(self):
        # Valid signature, but no donation with that orderId — ack so the gateway
        # stops retrying bytes that can never resolve.
        payload = {'payment': {'orderId': '00000000-0000-0000-0000-000000000000',
                               'status': 'settled', 'amount': 10000, 'currency': 'PLN'}}
        resp = self._post(payload)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)

    def test_soft_deleted_donation_still_settles(self):
        donation = self._pending()
        donation.delete()  # soft delete — Donation.objects can no longer see it
        resp = self._post(self._settled_payload(donation))
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        refreshed = Donation.all_objects.get(id=donation.id)
        self.assertEqual(refreshed.status, DonationStatus.SETTLED)

    # --- defence-in-depth IP allowlist ---------------------------------- #

    @override_settings(AXEPTA_WEBHOOK_ALLOWED_IPS=['203.0.113.7'])
    def test_source_ip_allowlist_blocks_foreign_ip(self):
        donation = self._pending()
        resp = self._post(self._settled_payload(donation), remote_addr='198.51.100.1')
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN)
        donation.refresh_from_db()
        self.assertEqual(donation.status, DonationStatus.PENDING)

    @override_settings(AXEPTA_WEBHOOK_ALLOWED_IPS=['203.0.113.7'])
    def test_source_ip_allowlist_admits_listed_ip(self):
        donation = self._pending()
        resp = self._post(self._settled_payload(donation), remote_addr='203.0.113.7')
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        donation.refresh_from_db()
        self.assertEqual(donation.status, DonationStatus.SETTLED)


@override_settings(AXEPTA_MAC_KEY=_TEST_MAC_KEY)
class InitiateDonationValidationTests(APITestCase):
    """
    The public initiate endpoint must reject malformed money before it ever
    creates a row or calls the gateway. The gateway client is patched so a
    passing validation cannot make a real network call.
    """

    url = reverse('payments:donation-initiate')

    @patch('payments.views.AxeptaPaymentService.create_payment_link', return_value='https://pay.example/x')
    def test_valid_donation_persists_and_redirects(self, link_mock):
        resp = self.client.post(
            self.url, {'email': 'donor@example.com', 'amount': '100.00', 'currency': 'PLN'},
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertIn('redirectUrl', resp.data)
        self.assertEqual(Donation.objects.count(), 1)
        link_mock.assert_called_once()

    @patch('payments.views.AxeptaPaymentService.create_payment_link')
    def test_zero_amount_is_rejected_before_gateway(self, link_mock):
        resp = self.client.post(
            self.url, {'email': 'donor@example.com', 'amount': '0.00', 'currency': 'PLN'},
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        link_mock.assert_not_called()
        self.assertEqual(Donation.objects.count(), 0)

    @patch('payments.views.AxeptaPaymentService.create_payment_link')
    def test_excessive_amount_is_rejected(self, link_mock):
        resp = self.client.post(
            self.url, {'email': 'donor@example.com', 'amount': '100001.00', 'currency': 'PLN'},
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        link_mock.assert_not_called()

    @patch('payments.views.AxeptaPaymentService.create_payment_link')
    def test_invalid_email_is_rejected(self, link_mock):
        resp = self.client.post(
            self.url, {'email': 'not-an-email', 'amount': '50.00', 'currency': 'PLN'},
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        link_mock.assert_not_called()

    @patch('payments.views.AxeptaPaymentService.create_payment_link')
    def test_status_field_cannot_be_client_supplied(self, link_mock):
        link_mock.return_value = 'https://pay.example/x'
        self.client.post(
            self.url,
            {'email': 'donor@example.com', 'amount': '50.00', 'currency': 'PLN',
             'status': 'SETTLED'},
            format='json',
        )
        donation = Donation.objects.get()
        # The injected status is ignored — a donation always opens as PENDING.
        self.assertEqual(donation.status, DonationStatus.PENDING)


class GatewayLanguageTests(APITestCase):
    """
    The hosted payment page carries its language in its own URL and there is no
    request field that sets it, so the link the gateway hands back is rewritten
    before the donor follows it. These tests pin the two halves that can fail
    silently: an unfamiliar URL must survive untouched, and the reader's locale
    must actually reach the service that does the rewriting.
    """

    url = reverse('payments:donation-initiate')

    def test_language_segment_follows_the_reader(self):
        localize = AxeptaPaymentService._localize_payment_link
        link = 'https://paywall.axepta.pl/en/pay/880544c1-bfb8-4c29-a6b4-f05672886ba5'
        self.assertEqual(
            localize(link, 'pl'),
            'https://paywall.axepta.pl/pl/pay/880544c1-bfb8-4c29-a6b4-f05672886ba5',
        )
        # The gateway has no French page, so a French reader gets the English one
        # rather than whatever the gateway would have defaulted to.
        self.assertEqual(
            localize(link, 'fr'),
            'https://paywall.axepta.pl/en/pay/880544c1-bfb8-4c29-a6b4-f05672886ba5',
        )
        self.assertEqual(localize(link, 'en'), link)

    def test_query_and_fragment_survive_the_rewrite(self):
        localize = AxeptaPaymentService._localize_payment_link
        self.assertEqual(
            localize('https://paywall.axepta.pl/en/pay/abc?token=x#top', 'pl'),
            'https://paywall.axepta.pl/pl/pay/abc?token=x#top',
        )

    def test_an_unfamiliar_link_is_left_alone(self):
        """A donor who reaches no payment page at all is worse off than one
        reading English, so anything but the known shape is passed through."""
        localize = AxeptaPaymentService._localize_payment_link
        for link in (
            'https://paywall.axepta.pl/pay/abc',
            'https://paywall.axepta.pl/payment/en/abc',
            'https://pay.example/x',
        ):
            self.assertEqual(localize(link, 'pl'), link)

    @patch('payments.views.AxeptaPaymentService.create_payment_link', return_value='https://pay.example/x')
    def test_locale_reaches_the_gateway_client(self, link_mock):
        resp = self.client.post(
            self.url,
            {'email': 'donor@example.com', 'amount': '50.00', 'currency': 'PLN', 'locale': 'fr'},
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(link_mock.call_args.args[1], 'fr')

    @patch('payments.views.AxeptaPaymentService.create_payment_link', return_value='https://pay.example/x')
    def test_a_request_without_a_locale_stays_polish(self, link_mock):
        """The vault always sends one; a stale cached bundle might not."""
        self.client.post(
            self.url, {'email': 'donor@example.com', 'amount': '50.00', 'currency': 'PLN'},
            format='json',
        )
        self.assertEqual(link_mock.call_args.args[1], 'pl')

    @patch('payments.views.AxeptaPaymentService.create_payment_link')
    def test_an_unknown_locale_is_rejected_before_the_gateway(self, link_mock):
        resp = self.client.post(
            self.url,
            {'email': 'donor@example.com', 'amount': '50.00', 'currency': 'PLN', 'locale': 'de'},
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        link_mock.assert_not_called()


class ReturnPageTests(APITestCase):
    """
    The gateway returns a donor to the page they gave from, so the result is
    shown there and in their language. The page comes from a closed list: the
    value ends up in a URL the gateway redirects to.
    """

    url = reverse('payments:donation-initiate')
    donation_id = '6f1c2a7e-0d4b-4b8e-9a51-3c2f7e1d9b40'

    def test_the_page_gives_the_path_and_the_setting_the_origin_and_outcome(self):
        build = AxeptaPaymentService._build_return_url
        self.assertEqual(
            build(self.donation_id, 'https://voctensemble.com/?donated=success', '/en/fundacja#wplata'),
            f'https://voctensemble.com/en/fundacja?donated=success&donation={self.donation_id}#wplata',
        )
        self.assertEqual(
            build(self.donation_id, 'https://voctensemble.com/?donated=failure', '/fr'),
            f'https://voctensemble.com/fr?donated=failure&donation={self.donation_id}',
        )

    @patch('payments.views.AxeptaPaymentService.create_payment_link', return_value='https://pay.example/x')
    def test_the_page_reaches_the_gateway_client(self, link_mock):
        resp = self.client.post(
            self.url,
            {'email': 'donor@example.com', 'amount': '50.00', 'currency': 'PLN',
             'locale': 'en', 'return_to': '/en/fundacja#wplata'},
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(link_mock.call_args.args[2], '/en/fundacja#wplata')

    @patch('payments.views.AxeptaPaymentService.create_payment_link', return_value='https://pay.example/x')
    def test_a_request_without_a_page_returns_to_the_polish_landing(self, link_mock):
        """A stale cached bundle sends none."""
        self.client.post(
            self.url, {'email': 'donor@example.com', 'amount': '50.00', 'currency': 'PLN'},
            format='json',
        )
        self.assertEqual(link_mock.call_args.args[2], '/')

    @patch('payments.views.AxeptaPaymentService.create_payment_link')
    def test_a_page_off_the_list_is_rejected_before_the_gateway(self, link_mock):
        for return_to in ('https://elsewhere.example/', '//elsewhere.example/', '/o-nas'):
            resp = self.client.post(
                self.url,
                {'email': 'donor@example.com', 'amount': '50.00', 'currency': 'PLN',
                 'return_to': return_to},
                format='json',
            )
            self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        link_mock.assert_not_called()
        self.assertEqual(Donation.objects.count(), 0)


class RetentionSweepTests(TestCase):
    """
    The two purges that make § 7's published periods true. Both delete HARD — a row that
    survives as `is_deleted=True` still holds the address, which is the outcome neither
    task may produce — so every assertion counts `all_objects`, never `objects`.
    """

    @staticmethod
    def _age(model, pk, *, created=None, updated=None):
        """
        `created_at` is auto_now_add and `updated_at` auto_now, so neither can be set
        through `save()`. A queryset update writes them directly, which is the only way
        to put a row in the past.
        """
        fields = {}
        if created is not None:
            fields['created_at'] = created
        if updated is not None:
            fields['updated_at'] = updated
        model.all_objects.filter(pk=pk).update(**fields)

    def _donation(self, status_value, *, age):
        donation = Donation.objects.create(
            email='donor@example.com', amount=Decimal('50.00'),
            currency=DonationCurrency.PLN, status=status_value,
        )
        self._age(Donation, donation.pk, created=timezone.now() - age)
        return donation

    def _lead(self, status_value, *, idle):
        lead = PatronLead.objects.create(
            first_name='Anna', last_name='Kowalska',
            email='anna@example.com', status=status_value,
        )
        self._age(PatronLead, lead.pk, updated=timezone.now() - idle)
        return lead

    # ── Donations ────────────────────────────────────────────────────────────────
    def test_failed_donation_past_retention_is_hard_deleted(self):
        donation = self._donation(
            DonationStatus.FAILED, age=DONATION_FAILURE_RETENTION + timedelta(days=1),
        )
        self.assertEqual(purge_failed_donations(), 1)
        self.assertFalse(Donation.all_objects.filter(pk=donation.pk).exists())

    def test_failed_donation_inside_retention_is_kept(self):
        """The reconciliation window: a late webhook can still settle a FAILED row."""
        donation = self._donation(
            DonationStatus.FAILED, age=DONATION_FAILURE_RETENTION - timedelta(days=1),
        )
        self.assertEqual(purge_failed_donations(), 0)
        self.assertTrue(Donation.all_objects.filter(pk=donation.pk).exists())

    def test_settled_donation_is_never_purged(self):
        """Accounting documentation, kept for the five years the policy publishes."""
        donation = self._donation(DonationStatus.SETTLED, age=timedelta(days=5 * 365))
        self.assertEqual(purge_failed_donations(), 0)
        self.assertTrue(Donation.all_objects.filter(pk=donation.pk).exists())

    def test_pending_donation_is_never_purged(self):
        """However old: a payment still in flight is not an expired record."""
        donation = self._donation(DonationStatus.PENDING, age=timedelta(days=5 * 365))
        self.assertEqual(purge_failed_donations(), 0)
        self.assertTrue(Donation.all_objects.filter(pk=donation.pk).exists())

    def test_soft_deleted_pending_donation_still_expires(self):
        """
        Otherwise it stays PENDING for ever, and PENDING is the one status the purge
        will not collect — an address held with no path out of the table.
        """
        donation = self._donation(DonationStatus.PENDING, age=timedelta(days=2))
        donation.delete()
        self.assertEqual(expire_stale_pending_donations(), 1)
        donation.refresh_from_db()
        self.assertEqual(donation.status, DonationStatus.FAILED)

    # ── Patron leads ─────────────────────────────────────────────────────────────
    def test_archived_lead_past_retention_is_hard_deleted(self):
        lead = self._lead(
            PatronLeadStatus.ARCHIVED, idle=ARCHIVED_LEAD_RETENTION + timedelta(days=1),
        )
        self.assertEqual(purge_expired_patron_leads()['archived'], 1)
        self.assertFalse(PatronLead.all_objects.filter(pk=lead.pk).exists())

    def test_dormant_lead_past_the_longer_window_is_hard_deleted(self):
        lead = self._lead(
            PatronLeadStatus.CONTACTED, idle=DORMANT_LEAD_RETENTION + timedelta(days=1),
        )
        self.assertEqual(purge_expired_patron_leads()['dormant'], 1)
        self.assertFalse(PatronLead.all_objects.filter(pk=lead.pk).exists())

    def test_a_lead_touched_recently_survives_both_sweeps(self):
        """`updated_at` carries the sentence: any hand on the lead is contact."""
        lead = self._lead(PatronLeadStatus.CONTACTED, idle=timedelta(days=30))
        self.assertEqual(purge_expired_patron_leads(), {'archived': 0, 'dormant': 0})
        self.assertTrue(PatronLead.all_objects.filter(pk=lead.pk).exists())

    def test_an_unarchived_lead_is_not_taken_on_the_archived_clock(self):
        """
        The windows must not cross: a NEW lead idle for thirteen months is inside the
        dormant period and has to stay until it ends.
        """
        lead = self._lead(
            PatronLeadStatus.NEW, idle=ARCHIVED_LEAD_RETENTION + timedelta(days=1),
        )
        self.assertEqual(purge_expired_patron_leads(), {'archived': 0, 'dormant': 0})
        self.assertTrue(PatronLead.all_objects.filter(pk=lead.pk).exists())

    def test_active_patron_is_never_purged(self):
        """A live relationship whose records belong to the donors' accounting regime."""
        lead = self._lead(PatronLeadStatus.ACTIVE, idle=timedelta(days=5 * 365))
        self.assertEqual(purge_expired_patron_leads(), {'archived': 0, 'dormant': 0})
        self.assertTrue(PatronLead.all_objects.filter(pk=lead.pk).exists())
