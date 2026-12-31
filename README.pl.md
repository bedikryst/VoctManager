# VoctManager

*Read this in [English](README.md).*

![Django 6](https://img.shields.io/badge/Django_6.0-092E20?logo=django&logoColor=white)
![React 19](https://img.shields.io/badge/React_19-20232A?logo=react&logoColor=61DAFB)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-316192?logo=postgresql&logoColor=white)
![Celery](https://img.shields.io/badge/Celery-37814A?logo=celery&logoColor=white)
![Anthropic](https://img.shields.io/badge/Claude_Sonnet_5_+_Opus_5-D97757?logo=anthropic&logoColor=white)

VoctManager obsługuje codzienną pracę VoctEnsemble, zawodowego zespołu wokalnego: obsadę, plany prób, nuty z adnotacjami, umowy i finanse projektów. Ma też pipeline AI, który z PDF-a z nutami robi skatalogowany wpis w archiwum.

Współzałożyłem fundację, która prowadzi zespół, i jestem jedynym programistą tego projektu. Zacząłem w lutym 2026. Wcześniej dyrektor artystyczny, który jest też dyrygentem, robił to wszystko ręcznie: rozpisywał, kto śpiewa którą partię, przygotowywał umowy, składał śpiewnik przed każdym koncertem i przepisywał metadane z PDF-ów.

**Strona publiczna:** [voctensemble.com](https://voctensemble.com) · **Status:** działa na produkcji, zespół korzysta z niego od sierpnia ([szczegóły](#status))

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-dark.png"><img src="docs/assets/hero-light.png" width="860" alt="Strona próby tenora na telefonie, jego partia 19:00–21:00, na tle ekranu, na którym dyrygent sprawdza, co model odczytał z partytury PDF"></picture>

<sub>Strona próby tenora na tle ekranu, na którym dyrygent sprawdza, co model odczytał z partytury.</sub>

---

## Status

Pierwszy koncert w systemie (u św. Andrzeja Boboli, maj 2026) to były głównie dane, które wpisałem sam, żeby sprawdzić cały proces. Proces zadziałał, ale dyrygent z niego nie korzystał. Swoją pracę robi świetnie i między próbami nie ma czasu na naukę nowych narzędzi, czego nie przewidziałem. Namówienie go, żeby otworzył aplikację w zwykły wtorek, okazało się trudniejsze niż cała strona techniczna.

Koncert z końca sierpnia poprowadził przez aplikację już sam, a chórzyści korzystali z niej w trakcie koncertu. Październikowy program przygotowywali w niej i dyrygent, i większość chóru. Na bieżąco przysyła mi uwagi, a opisany niżej plan próby powstał z dwóch jego zgłoszeń. Kiedy trwają przygotowania do koncertu, otwiera aplikację codziennie. Od 20 września do 1 października przez przycisk w aplikacji przyszło 59 zgłoszeń, większość od niego, kilka od chórzystów, a 53 z nich zamknąłem tego samego dnia.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/feedback-sheet-dark.png"><img src="docs/assets/feedback-sheet-light.png" width="240" alt="Okno zgłoszenia otwarte na telefonie: wybrany rodzaj Pomysł i wpisana notatka z prośbą, żeby odtwarzacz pamiętał tempo dla każdego utworu"></picture>

<sub>Okno zgłoszenia z przykładową notatką.</sub>

## Co w nim jest

- **Obsada.** Przeciąganiem, z podziałem na sekcje, prowadzącymi sekcji i kolejnością miejsc. Instrumentaliści mają konta i partie tak samo jak śpiewacy.
- **Plany prób.** Kolejność utworów na każdą próbę i osobne okno czasowe dla każdego śpiewaka. [Więcej niżej](#plan-próby).
- **Cyfrowy pulpit.** Czytnik PDF na tablet: kolejne strony wczytane z wyprzedzeniem, pedał Bluetooth, blokada wygaszania ekranu, zoom szczypnięciem. Śpiewacy i dyrygent mogą nanosić na nuty oddechy, dynamikę, widełki, fermaty i odręczne notatki (rysik rysuje, palec przewija). Znaki leżą na czterech warstwach: cały chór, prowadzący próbę, zarząd i prywatna warstwa każdego śpiewaka, której nie widzą nawet managerowie. Pilnuje tego serwer.
- **Ścieżki do ćwiczenia.** Każda linia głosu ma osobne nagranie, a dyrygent może dodać nagranie tempo giusto, czyli swoje wykonanie całego utworu. Śpiewak słucha całego chóru, samego swojego głosu albo wszystkich poza sobą, w tempie 85, 90, 95 albo 100%, z pętlą A/B i kamertonem do dźwięku początkowego.
- **Śpiewniki.** Gotowy do druku skoroszyt z repertuaru projektu: strona tytułowa, spis treści, karta tytułowa przed każdym utworem, ciągła numeracja stron, zakładki PDF, opcjonalnie układ do druku dwustronnego. Wspólne znaki dyrygenta są drukowane w każdym egzemplarzu, a pobranie przez śpiewaka dokłada jego prywatną warstwę. Zakreślacz drukuje się jako podkreślenie, bo półprzezroczysty pas na czarno-białej drukarce laserowej zamienia się w szarość na nutach.
- **Nuty licencjonowane.** Każde wydanie ma status prawnoautorski, a niesklasyfikowane traktujemy jak chronione. Chronione nuty zostają w aplikacji i dostają znak wodny generowany na serwerze dla każdego odbiorcy: numer egzemplarza, imię i nazwisko, koncert, data. Znak nie zawiera adresu e-mail, bo te kartki się drukuje i zostawia na pulpitach. Każde pobranie trafia do logu, a przy składaniu śpiewnika system ostrzega, gdy egzemplarzy ma być więcej, niż zespół kupił.
- **Finanse.** Budżety, honoraria, wydatki i granty projektów. [Więcej niżej](#finanse).
- **Wiadomości.** Wątki między śpiewakami a zarządem i kanał ogłoszeń w każdym projekcie, dostarczane w aplikacji, mailem (EmailLabs) i przez web push. Celowo bez statusu obecności i wskaźnika pisania.
- **Przycisk zgłoszeń.** Na każdym ekranie. Wysyła notatkę użytkownika razem ze stroną, urządzeniem i ostatnim błędem z konsoli, bo sam tekst najczęściej brzmiał „nie działa”. Zgłoszenie zostaje po usunięciu konta autora. Tędy dyrygent przysyła większość swoich próśb.
- **Powiadomienia o koncertach i rezerwacje miejsc** na publicznej stronie: podwójne potwierdzenie zapisu, wersja treści zgody pilnowana przez serwer i bez zapisywania adresu IP ani user agenta.
- **Redakcja tekstów strony.** Teksty publicznej strony leżą w gicie, po polsku, angielsku i francusku. Redaktorzy, którzy nie są programistami, proponują zmiany na stronie redakcji albo klikając tekst bezpośrednio na działającej stronie, w edytorze, który pokazuje kursywę i linki tak, jak widzi je czytelnik. Recenzent przyjmuje albo odrzuca każdą propozycję, a przyjęta zmiana trafia na stronę wyłącznie jako diff w gicie, który czytam przed wdrożeniem. Propozycja staje się nieaktualna, jeśli tekst pod nią zdążył się zmienić. Zapis zaufanego tłumacza omija recenzję tylko wtedy, gdy przechodzą sprawdzenia, które nie wymagają znajomości języka: znaczniki builda i adresy linków zgadzają się z wersją polską.
- **Darowizny** przez Axepta BNP Paribas, z weryfikacją podpisu MAC i uzgadnianiem płatności w Celery.
- Polski, angielski i francuski, kalendarze iCal, jasny i ciemny motyw, cztery role (admin, manager, artysta, ekipa) sprawdzane po stronie API.

| Na pulpicie | Ćwiczenie w domu |
|:---:|:---:|
| <img src="docs/assets/annotations-en.gif" width="340" alt="Śpiewak zaznacza nuty na własnej warstwie pulpitu: dwa palce przybliżają nuty, potem kółko piórem, zakreślone łacińskie słowa, widełki crescendo i zakryty niemiecki tekst"> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/materials-singer-dark.png"><img src="docs/assets/materials-singer-light.png" width="240" alt="Konsola ćwiczeń tenora na telefonie: gra sam jego głos, pozostałe są wyciszone, niżej tempo i pętla"></picture> |

<sub>Animacje są nagrane w angielskiej wersji interfejsu, zrzuty ekranu w polskiej.</sub>

<img src="docs/assets/comment-mode-light.png" width="860" alt="Strona główna publicznej strony w trybie uwag: akapit pod nagłówkiem „Zaczęło się od tęsknoty.” podświetlony na stronie, obok panel edycji z przeredagowanym tekstem i uwagą dla redakcji">

<sub>Publiczna strona w trybie uwag. Kliknięty tekst otwiera się w panelu edycji. Propozycja i uwaga są przykładowe i nie zostały zapisane.</sub>

## Pipeline nut

Po wrzuceniu PDF-a z nutami w ciągu kilku minut w archiwum pojawia się skatalogowany utwór: kompozytor dopasowany do MusicBrainz i Wikidanych, części, tekst śpiewany, IPA wers po wersie i tłumaczenia śpiewne. Dyrygent to przegląda i poprawia. Nota programowa powstaje dopiero potem, z poprawionych danych.

```
upload PDF
  → rusza łańcuch Celery, przeglądarka subskrybuje Server-Sent Events
  → jedno wywołanie Sonneta 5 czyta cały dokument
    (warstwa tekstowa albo skan; tonacja, kompozytor i aranżer,
     części, tekst śpiewany, IPA, tłumaczenia)
  → kompozytor i utwór dopasowane do MusicBrainz (MBID) i Wikidanych (QID)
  → nagrania referencyjne wyszukane w Spotify i YouTube
  → każde pole zapisane razem z pochodzeniem
  → dyrygent sprawdza, poprawia, zatwierdza → publikacja
  → notę programową pisze Opus 5, na żądanie, ze sprawdzonych danych
```

Każde pole, które przyszło z modelu albo z zewnętrznego API, ma zapisane pochodzenie (model, wersja promptu, źródło, pewność, data). Ekran weryfikacji oznacza każde pole kolorową kropką, która mówi, na ile można mu ufać: sprawdzone ręcznie, znalezione w MusicBrainz albo Wikidanych, albo odczytane przez model i jeszcze niesprawdzone. Kliknięcie kropki przy polu, które się zgadza, zatwierdza je bez przepisywania. Pewności, którą podaje sam model, nie pokazujemy, bo wychodziła około 95% niezależnie od tego, czy pole było dobre, czy złe. Kanoniczne identyfikatory pochodzą wyłącznie z MusicBrainz i Wikidanych.

Ponawianie zależy od tego, czy nieudane wywołanie zostało policzone do rachunku ([`ai_client.py`](backend/archive/infrastructure/ai_client.py)):

| Błąd | Płatny? | Co się dzieje |
|---|---|---|
| 529 overloaded, 5xx, 429, timeout połączenia | nie | Ponowienie po kilkudziesięciu sekundach do kilku minut. Interfejs pokazuje „usługa zajęta, ponawiam". |
| Ucięcie na `max_tokens` | tak | Podwojenie budżetu wyjścia i ponowienie, najwyżej dwa razy. Przy tym samym budżecie odpowiedź urwałaby się w tym samym miejscu. |
| 400, autoryzacja, uprawnienia | nie | Łańcuch się zatrzymuje. Ponowienie nic nie da. |

Jeden ingest kosztuje $0.04–0.20. Partytura w całości po polsku jest na dole widełek, bo nie potrzebuje IPA ani tłumaczenia. Są trzy limity wydatków: na jeden przebieg, na wydanie przez cały jego czas życia i dzienny dla całej organizacji, który działa jak bezpiecznik. PDF, który już raz przeszedł przez pipeline, jest rozpoznawany po sumie SHA-256 i model w ogóle nie jest wywoływany. Prompt systemowy jest w cache, PDF celowo nie. Każdy PDF jest czytany raz, więc zapis do cache dodawałby 25% do największego kosztu wejścia i prawie nigdy nie zostałby odczytany.

<img src="docs/assets/score-ingestion-en.gif" width="720" alt="Wgranie PDF-a, postęp pipeline'u na żywo i ekran weryfikacji skatalogowanego utworu: pola do sprawdzenia, dopasowany kompozytor, śpiewany tekst z IPA, tłumaczenie i notka programowa">

<sub>Nagranie prawdziwego przebiegu; czekanie na pipeline i przewijanie są przyspieszone. Nuty: Giovanni Priuli, <i>Ave dulcissima Maria</i>, skład nutowy <a href="https://www.mutopiaproject.org/">Mutopia Project</a> (CC BY-SA 3.0). Na pulpicie wyżej <i>Ave verum corpus</i> Mozarta w opracowaniu Carla Reineckego, również z Mutopii (CC BY 4.0).</sub>

Szczegóły: [`docs/archive-ai-ingestion-pipeline.md`](docs/archive-ai-ingestion-pipeline.md).

## Agent zgłoszeń

Od listopada na zgłoszenia wysłane przyciskiem uwag odpowiada agent. Widzi zgłoszenie, inne zgłoszenia tej samej osoby z dwudziestu minut przed nim i dwóch minut po nim, ekran i rolę autora, ale nie jego imię ani adres e-mail. Czyta kod aplikacji w wersji wdrożonej, a gdy aplikacja autora jeszcze się nie zaktualizowała, z commita jego starszego panelu, przez trzy narzędzia tylko do odczytu oparte na gicie: wyszukiwanie, czytanie pliku i listę folderu. Potem decyduje, czy zgłoszenie w ogóle wymaga odpowiedzi. Większość pomysłów i podziękowań nie wymaga. Odpowiedź przychodzi w aplikacji jako wiadomość od „Asystenta AI”, z powiadomieniem push. Ja dostaję każdy wynik, także milczenie, razem z notatką agenta o wszystkim, co wygląda na błąd.

<img src="docs/assets/support-agent-en.gif" width="720" alt="Dyrygent pyta przez formularz zgłoszeń, kto dostał najwyższe honorarium za ostatni koncert. Agent odpisuje w Wiadomościach, że nie widzi danych zespołu, wskazuje zakładkę z honorariami i eksport CSV, w którym da się je posortować">

<sub>Prawdziwa wymiana z produkcji, przetłumaczona na angielski i skrócona do pierwszego pytania. Odpowiedź jest tu odtworzona bez wywołania modelu, a czekanie na nią pominięte.</sub>

Dwie zasady sprawdza kod, zanim odpowiedź wyjdzie: musi być w języku zgłoszenia i nie może zdradzać płci autora ani własnej, która po polsku wchodzi w prawie każdy czasownik w czasie przeszłym („kliknąłeś”). Odpowiedź, która łamie którąś z nich, jest wstrzymywana i trafia tylko do mnie.

Zestaw do ewaluacji zbudowałem z 81 zgłoszeń ze skrzynki. 17 to pytania z odpowiedzią wzorcową napisaną na podstawie kodu ich wersji, a 4 z nich odłożyłem i nie używałem przy strojeniu. 11 to zgłoszenia, na które nie należy odpowiadać. Bramka, po trzy przebiegi na każde odłożone pytanie, nie dopuszczała żadnego twierdzenia z listy błędnych odpowiedzi danego pytania, żadnego pominięcia faktu oznaczonego jako krytyczny, odpowiedzi w złym języku ani formy z rodzajem, i wymagała co najmniej 85% wszystkich faktów wzorcowych. Przeszła z wynikiem 27 z 30. Fakty krytyczne jednego z odłożonych pytań oznaczyłem po przeczytaniu wyników, według tej samej reguły co pozostałe; w wersji ustalonej przed przebiegiem bramka nie przeszła przez ten jeden fakt. Przeczytałem też wszystkie dwanaście odpowiedzi na odłożone pytania i każdą wysłałbym bez zmian.

Agent działa od 10 listopada. W pierwszych dwóch dniach przeczytał 13 zgłoszeń po polsku, rumuńsku i francusku. Na 7 odpowiedział, a ja przeczytałem każdą odpowiedź: wszystkie były poprawne. Trzy z nich trafiły też do mnie z notatką o błędzie albo luce. Pozostałe 6, same pomysły i pochwały, zostawił bez odpowiedzi i za każdym razem słusznie. Przebiegi kosztowały od $0.02 do $0.31, razem $1.60, i trwały od 3 do 43 sekund.

Strojenie szło przez Claude Code na subskrypcji, bo pierwsza ewaluacja przez API wyczerpała saldo $5 po 13 przebiegach. Przebieg kosztuje około $0.24 w cenach API, licząc tokeny przebiegów na odłożonych pytaniach, i przestaje szukać przy $1.50. Model to Opus 5.5 przy `effort: high`, wybrany w porównaniu, w którym Haiku odpowiedział dobrze na 3 z 7 pytań strojenia, a Opus na 10 z 13. Kod: [`backend/support/`](backend/support/).

## Plan próby

Dyrygent układa utwory na próbę w kolejności. Każdy wiersz może mieć czas w minutach, notatkę („od t. 40, pierwsze czytanie") i linie głosów, które nie są potrzebne. Sekcyjną definiują litery głosów (S, A, T, B), więc śpiewak dopisany później do obsady jest na nią wołany automatycznie. Z planu każdy śpiewak dostaje własne okno, np. „Twoja część 19:00–20:15", żeby nikt nie czekał na utwory, których nie śpiewa. O to prosił dyrygent. Nazwał to szacunkiem dla czasu ludzi.

Plan trafia do chóru dopiero wtedy, gdy dyrygent go wyśle, a nie przy każdej zmianie. Po próbie odhacza, co zostało zrobione, a siatka utworów i prób pokazuje, ile razy każdy utwór był ćwiczony. Próbę może przekazać asystentowi z konkretnymi uprawnieniami: sprawdzanie obecności, oznaczenia w nutach chóru, otwieranie materiałów.

| Edycja planu | Co widzi tenor |
|:---:|:---:|
| <img src="docs/assets/rehearsal-plan-en.gif" width="560" alt="Dyrygent przesuwa utwór wyżej w planie próby, wydłuża inny, dopisuje notatkę, dodaje utwór i przerwę, a potem zapisuje plan i wysyła zmiany wszystkim wezwanym"> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/rehearsal-singer-dark.png"><img src="docs/assets/rehearsal-singer-light.png" width="240" alt="Strona próby tenora na telefonie: jego część trwa 19:00–21:00, pierwszy utwór jest oznaczony jako bez jego głosu"></picture> |

## Finanse

Budżety, honoraria, wydatki i granty projektów w jednej księdze, którą zatwierdza zarząd. Zastąpiła trzy ekrany, z których każdy liczył honoraria po swojemu.

- Każdy zapis idzie przez serwis i trafia do tabeli `FinanceEvent`, do której można tylko dopisywać. Tabela nie ma miękkiego usuwania, więc wpisów nie da się ukryć.
- Umowa zapamiętuje kwotę i wykonawcę z dnia wystawienia. Zmiana któregokolwiek oznacza unieważnienie umowy i wystawienie nowej, a numer unieważnionej przepada.
- Numery umów idą z licznika prowadzonego osobno dla każdego roku i rodzaju umowy, blokowanego przez `select_for_update()` w transakcji wystawienia.
- Pieniądze z grantu przypisuje się do pozycji budżetu i do pojedynczych kosztów. Limity wkładu własnego i kosztów administracyjnych są sprawdzane w ramach każdej umowy dotacyjnej, a plan eksportuje się jako kosztorys do wniosku grantowego.
- Śpiewacy nie widzą w aplikacji żadnych kwot, także swoich.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/funding-grant-dark.png"><img src="docs/assets/funding-grant-light.png" width="720" alt="Strona grantu: kwota obciążona, przyznana, wpłacona i pozostała oraz koszty obciążone w kolejnych projektach"></picture>

## Kilka decyzji

**Dwa frontendy.** Panel to SPA w Reakcie, a strona publiczna to osobna aplikacja w Astro. Google Ad Grants wymagał stron, które da się zaindeksować, a SPA pokazywało crawlerom pusty div. Astro generuje statyczny HTML i ładuje Reacta tylko tam, gdzie jest stan: przy darowiźnie, bramce audio i przyklejonym nagłówku.

**Nota programowa powstaje po weryfikacji.** Wcześniej generowała się na końcu pipeline'u z niesprawdzonych danych, więc zły kompozytor albo epoka mogły trafić do drukowanego programu koncertu. Teraz to osobne zadanie, uruchamiane z ekranu weryfikacji albo przy zatwierdzeniu.

**Sonnet 5 czyta, Opus 5 pisze noty.** Nota programowa to jedyny tekst, który publiczność czyta słowo w słowo, więc dostaje mocniejszy model, za około centa więcej na notę. Przejście na nową generację nie sprowadziło się do zmiany stałej: na Sonnecie 5 brak klucza `thinking` oznacza włączone myślenie adaptacyjne, a nie wyłączone, więc wywołanie, które polegało na pominięciu tego klucza, zaczęłoby myśleć. Klient ustawia `thinking` jawnie w każdym wywołaniu.

**Adnotacje odświeżają się przez odpytywanie.** Otwarty pulpit co 20 sekund pyta mały endpoint o odcisk stanu i pobiera znaki tylko wtedy, gdy się zmienił. Przy Server-Sent Events przez całą próbę byłoby otwartych około trzydziestu połączeń, żeby zyskać sekundę czy dwie.

**Ogłoszenia czekają na dyrygenta.** W trwającym projekcie każda zmiana zapisuje się od razu, więc aplikacja zawsze pokazuje aktualne dane, ale to, co dostanie chór, czeka w kolejce, aż dyrygent to opublikuje. Pięć zmian w próbach daje jedną wiadomość, literówka poprawiona minutę później nie dociera do nikogo, a kto ma kilka zmian, dostaje jedno zestawienie zamiast maila o każdej. Dwunastu śpiewaków i pięć prób to dwanaście maili, nie sześćdziesiąt.

## Co zrobiłem źle

**Pierwszy pipeline był łańcuchem małych wywołań modelu** (tożsamość, części, tekst, tłumaczenia). Każde widziało tylko swój fragment, więc przy znanych hymnach model zwracał tekst kanoniczny zamiast tego, co było wydrukowane. Jedno wywołanie na cały dokument to naprawiło i przy okazji wyszło taniej.

**Przez dwa miesiące mój ewaluator nie miał danych.** Ewaluator na złotym zestawie powstał w czerwcu, a sam zestaw dopiero w sierpniu. Kiedy w końcu zmierzyłem przejście na Sonneta 5, okazało się, że mój powód (lepsze czytanie skanów) nie ma znaczenia, bo archiwum to prawie wyłącznie PDF-y cyfrowe od początku. Sonnet 5 został, bo przy tej samej dokładności był tańszy i szybszy. Zestaw nadal daje 100% w każdej konfiguracji, więc jeszcze ich nie rozróżnia.

**Adnotacje offline nie działały, a byłem pewien, że działają.** Zapisy szły prosto do API. Gdy zapis się nie udał, aktualizacja optymistyczna była cofana, a błąd połykany, więc znak postawiony bez zasięgu po prostu znikał. Pobieranie koncertu na offline pomijało też adnotacje. Teraz identyfikator znaku nadaje klient, więc znak można edytować i zmazać, zanim zobaczy go serwer. Zapisy do tego samego znaku są w kolejce scalane (utworzenie, a po nim zmazanie, nie wysyła nic), a ponowione utworzenie nie przywraca zmazanego znaku. Pełnego cyklu offline i powrotu do sieci na prawdziwym tablecie jeszcze nie sprawdziłem.

**Testy pisałem najpierw do pipeline'u AI**, bo tam były ciekawe błędy. Umowy, obecności i honoraria dostały testy późno, a prawdziwe błędy wychodziły właśnie tam.

## Utrzymanie

- Dwa endpointy zdrowia: `/api/health/` do liveness (niczego nie dotyka) i `/api/health/ready/` do readiness (Postgres i Redis). Redis jest sprawdzany zapisem i odczytem klucza, bo Redis na `maxmemory` z `noeviction` dalej odpowiada na `PING`.
- Zadanie Celery beat pinguje zewnętrzny monitor heartbeat, a alert przychodzi, gdy pingi ustają.
- Zewnętrzny monitoring dostępności i ważności certyfikatu TLS.
- Rejestr czynności przetwarzania, lista podmiotów przetwarzających z umowami powierzenia i zaplanowane usuwanie danych po okresie retencji. Kopie zapasowe trafiają do Google Workspace fundacji, więc nie dochodzi żaden nowy podmiot przetwarzający.
- Codzienne kopie zapasowe poza serwerem i próba odtworzenia ([`infra/restore-drill.sh`](infra/restore-drill.sh)), która wgrywa je do tymczasowej bazy i sprawdza liczby wierszy, pliki mediów i stan migracji. Instrukcje: [`docs/backups.md`](docs/backups.md), [`docs/monitoring.md`](docs/monitoring.md).
- CI puszcza ruff, mypy (strict) i testy backendu na PostgreSQL 16 przy każdym pushu.
- Testy frontendu obejmują zapisy, których nie da się cofnąć (publikacja projektu wysyła mail do całego chóru; RSVP, obecności i aktywacja konta działają w czyimś imieniu), oraz logikę, która musi się zgadzać z serwerem, np. liczenie honorariów. Resztę panelu sprawdzam ręcznie.
- Ewaluator na złotym zestawie przepuszcza prawdziwe partytury przez działający pipeline i mierzy dokładność pól, koszt i czas.

## Czego nie robię

- **Prometheus, Grafana, OpenTelemetry.** Jeden droplet, jedna osoba do utrzymania, brak SLO. To, co muszę wiedzieć, mówią mi monitoring dostępności, heartbeat i logi.
- **Replikacja Postgresa.** Replika na tym samym droplecie dzieli z bazą dysk i zasilanie. Utratę instancji pokrywają kopie zapasowe, których odtwarzanie jest przetestowane.
- **Klaster Redisa.** Jedna instancja wystarcza na cache i brokera Celery.

## Otwarte

- [ ] Przypadki w złotym zestawie, które faktycznie różnicują konfiguracje modelu
- [ ] Szyfrowanie Fernet w spoczynku dla pól umów i finansów; niezmienność logu finansów wymuszona na poziomie bazy
- [ ] CI frontendu i testy end-to-end w Playwright
- [ ] Rate limiting na brzegu (Cloudflare + WAF) obok throttlingu DRF
- [ ] Automatyczne testy dostępności wobec wymagań EAA
- [ ] Deploy bez przestoju

## Stack

**Backend:** Python 3.13, Django 6, DRF, PostgreSQL (psycopg 3), Redis, Celery, DTO w Pydanticu na granicy serwisów. Logowanie przez JWT w ciasteczku `httpOnly`, `Secure`, `SameSite=Lax` z CSRF double-submit, więc SPA nie ma dostępu do tokenu.

**Panel:** React 19, Vite 7, TypeScript 5.9, Feature-Sliced Design, TanStack Query v5, Zustand, Tailwind v4, Framer Motion, React Hook Form + Zod, Radix.

**Strona publiczna:** Astro 7 z wyspami Reacta, ręcznie pisany CSS, fonty hostowane u siebie (bez zewnętrznego CDN, więc adresy IP odwiedzających nie trafiają do nikogo trzeciego), View Transitions.

**Dokumenty i AI:** WeasyPrint, pypdf, pypdfium2. SDK Anthropic jest przypięte do konkretnej wersji, bo pipeline zależy od zachowań, które zmieniają się między wersjami: natywnego wejścia PDF, structured outputs, prompt cachingu, myślenia adaptacyjnego.

**Infrastruktura:** Docker Compose (ta sama konfiguracja na dev i prod), Nginx, Gunicorn z workerami Uvicorn, GitHub Actions.

## Architektura

```mermaid
graph TD
    Client([Przeglądarka / tablet]) -->|HTTPS| Nginx[Nginx]

    Nginx -->|statyczny HTML| Astro[Astro 7 · strona publiczna]
    Nginx -->|/panel| React[React 19 SPA · FSD]
    Nginx -->|/api| Gunicorn[Gunicorn / Uvicorn]

    Astro -->|/api/payments · /api/contact| Gunicorn
    React -->|TanStack Query · JWT w ciasteczku| Gunicorn

    Gunicorn <-->|psycopg3| DB[(PostgreSQL)]
    Gunicorn -->|kolejka zadań| Redis[(Redis)]

    Redis <--> Celery[Workery Celery]
    Celery <--> DB
    Celery -->|WeasyPrint / pypdf| Files[Dokumenty · śpiewniki]
    Celery -->|EmailLabs · VAPID| Notify[E-mail · web push]

    Celery -->|natywne wejście PDF| Claude[Claude Sonnet 5]
    Celery -->|zapytania po ekstrakcji| Ext[MusicBrainz · Wikidane<br/>Spotify · YouTube]
    Ext -.->|cache| Redis
    Claude -->|pola z pochodzeniem| DB

    Celery -->|nota programowa, po weryfikacji| Opus[Claude Opus 5]
    Opus -->|pola z pochodzeniem| DB

    classDef default fill:#1f2937,stroke:#4b5563,color:#f3f4f6;
    classDef db fill:#059669,stroke:#047857,color:#ffffff;
    classDef ai fill:#D97757,stroke:#b85c3e,color:#ffffff;
    class DB,Redis db;
    class Claude,Ext,Opus ai;
```

Łańcuch ingestu to `prepare_document → analyze_score → resolve_composer_and_piece → persist_analysis → lookup_spotify → lookup_youtube → finalize_edition`. `generate_program_note` działa osobno, po weryfikacji. Postęp płynie z asynchronicznego endpointu ASGI (`GET /api/archive/editions/<id>/events/`), więc produkcja chodzi na `gunicorn config.asgi -k uvicorn.workers.UvicornWorker`.

## Uruchomienie lokalne

Potrzebne: Docker, Compose v2 i GNU Make.

```bash
git clone https://github.com/bedikryst/VoctManager.git
cd VoctManager
cp .env.example .env
cp frontend/.env.example frontend/.env
make up
make migrate && make seed && make superuser
```

`make seed` tworzy realistyczny zestaw danych: 28 śpiewaków w każdym stanie konta (aktywne, zaproszone, zarchiwizowane), organistę i pianistkę, 2 dyrygentów, 5 osób ekipy i 8 projektów na każdym etapie wraz ze śpiewnikami. Jeden z nich, msza za kilka dni, pokazuje nowsze funkcje: skład czytany sekcjami, z liderami sekcji, asystenta dyrygenta, plany prób (dwie odbyte próby odhaczone i opisane, najbliższa wysłana chórowi, próba sekcyjna i generalna z instrumentalistami) oraz nuty z oznaczeniami na wszystkich czterech warstwach. Finanse pokrywają każdy stan budżetu: zakończony koncert z zamkniętym budżetem, podpisanymi umowami o kolejnych numerach i rozliczonym grantem, mszę z zatwierdzonym planem i częścią kosztów zapłaconą oraz projekty robocze na etapie planowania. Do tego wiadomości, darowizny, oczekujące ogłoszenia, powiadomienia i notatnik. Można go uruchamiać wielokrotnie. Loguje się adresem e-mail: `admin@voctmanager.test / admin123`, `manager@voctmanager.test / manager123`, `crew@voctmanager.test / crew123`, a śpiewacy jako `singer00@voctmanager.test / password123` i kolejne. Istniejący już użytkownik `admin` zachowuje swój adres.

```bash
python manage.py seed_db --artists 12 --no-media   # mniej danych, szybciej
python manage.py seed_db --clear                   # wyczyść i zasiej od nowa
python manage.py seed_db --seed 2026               # powtarzalnie
```

- API: `http://localhost:8000/api/`
- Dokumentacja OpenAPI: `http://localhost:8000/api/docs`
- Panel: `http://localhost:5173/panel` (`cd frontend && npm install && npm run dev`)
- Strona publiczna: `http://localhost:4321` (`cd web && npm install && npm run dev`)

Build Astro potrzebuje zdjęć w `web/src/assets/photos/` i filmów w `web/src/assets/videos/`. Oba katalogi są w `.gitignore` (oryginały należą do współpracowników), a bez nich build zatrzymuje się z błędem.

## Deploy

```bash
cd ~/VoctManager && git pull && make deploy
```

`make deploy` wykonuje `gc → build → up -d → migrate → migrate --check → gc` i zatrzymuje się na pierwszym błędzie. Migracje nie uruchamiają się same, a `migrate --check` wywala deploy, jeśli jakaś została. `frontend/Dockerfile` buduje panel (Vite) i stronę publiczną (Astro + Sharp) i serwuje oba z jednego obrazu `nginx:1.27`, więc na serwerze nie ma Node'a. Build potrzebuje około 3 GB wolnego RAM-u, a [`infra/docker-gc.sh`](infra/docker-gc.sh) sprząta stare warstwy przed buildem i po nim.

## Jak to powstaje

VoctManagera buduję z agentami AI, głównie z Claude Code. Każdy agent czyta ten sam plik instrukcji, a projekt prowadzi własne notatki między sesjami. Decyzje produktowe, architektura, limity kosztów i to, czego nie budujemy, są moje.

Większość pracy zaczyna się od pisemnej specyfikacji: od sierpnia powstało ich 77, w tym uwagi dyrygenta rozpisane na ponumerowane punkty, projekty funkcji i audyty gotowej pracy. Specyfikacje i pliki agentów są poza repozytorium, bo dotyczą wewnętrznych spraw zespołu. Każda kończy się statusem, który mówi, co sprawdzono, a czego nie, na przykład *„built, audited and committed … neither seen in a browser”*.

Każdy push uruchamia CI: ruff, mypy w trybie strict, kontrolę migracji i testy backendu na PostgreSQL 16. Potem sprawdzam zmianę na telefonach i tabletach, których używa chór, a zgłoszenia dyrygenta z przycisku w aplikacji wyłapują to, co mi umknęło.

---

**Krystian Bugalski** · [GitHub](https://github.com/bedikryst) · [LinkedIn](https://www.linkedin.com/in/krystian-bugalski) · krystian@bugalski.dev
