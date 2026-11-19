# Werkplanning — PHP-versie

Dezelfde app als de originele webversie, maar volledig in PHP met een MySQL-database en e-mail via SMTP.
Geen framework, geen Composer: uploaden, config invullen, installeren.

## Versie 1.8.46
- Kalender: kies zelf je weergave via de knop "Weergave": Rustig, Met dagpaneel, Tijdlijn of Agenda. De keuze volgt je account.
- Eén compacte werkbalk, filters achter de knop "Filters", medewerkers als ronde knopjes om snel te filteren.
- Afgeronde taken lichtgrijs met vinkje, afwezigheid als dunne rode streep, herhalende taken samengevat.
- Weekweergave met strook "Hele dag" en een rode nu-lijn.

## Versie 1.8.42
- Afwezigheid ingeven via het gebruikersmenu (rechtsboven) in plaats van een aparte menupagina.
- Planners en beheerders zien afwezige medewerkers als klein rood label per dag in kalender en planning.
- Wie zelf afwezig is, ziet die dag volledig rood in zijn planning en kalender.
- Afwezige medewerkers zijn niet meer te kiezen in een nieuwe taak of bij het inplannen.
- De gestreepte afwezigheidsbalk bovenaan is verwijderd.

## Versie 1.8.39
- Avant-pagina vernieuwd: tekening van de Avant met klepelmaaier (licht op wanneer hij meedraait), grote urenteller, aparte onderhoudskaarten met ring, duidelijke start/stop-balk.
- Snelle Avant-knop rechtsonder op elke pagina voor wie toegang heeft: starten met of zonder klepelmaaier, tijd zien en stoppen. Klapt vanzelf in en schuift weg bij scrollen.

## Versie 1.8.38
- Nieuw: pagina "Afwezigheid". Medewerkers blokkeren zelf dagen voor verlof of afwezigheid (hele dag, voormiddag, namiddag of eigen uren), reden is optioneel.
- Afwezige medewerkers kunnen geen taak krijgen in die periode (ook niet bij verplaatsen, inplannen van meldingen of terugkerende taken).
- Afwezigheid staat meteen vast (geen goedkeuring); overlappende taken geven een waarschuwing en een opvallende mail aan de planners.
- Afwezigheden van het team staan bovenaan Planning en Kalender.

## Versie 1.8.37
- Venster "Niet afgehandeld": nettere opbouw, namen naast elkaar, knoppen altijd op dezelfde plaats, afvinkvakje, gsm-weergave.
- Terugkerend: uitleg (tooltip) bij "Nu inplannen" en "Planning resetten".

## Wat heb je nodig?

- PHP 8.1 of nieuwer, met de extensies `pdo_mysql`, `curl`, `openssl` en `mbstring`
- MySQL 8 (of MariaDB 10.5+)
- Een SMTP-account om e-mails te versturen
- Optioneel: een Google Maps-sleutel (adres zoeken en kaart) en een Firebase-project (pushmeldingen)

## Installeren

1. Zet de inhoud van deze map in de webmap van je domein (bijvoorbeeld `public_html`).
2. Kopieer `config.example.php` naar `config.php` en vul je gegevens in:
   - databasegegevens
   - `base_url`: het adres van de app, zonder slash op het einde
   - SMTP-gegevens
   - `uploads_dir`: een map **buiten** de webmap waar foto's bewaard worden
   - eventueel de Google Maps- en Firebase-gegevens
3. Maak een lege database aan en geef je databasegebruiker rechten op die database.
4. Open `https://jouwdomein.be/install.php` in de browser:
   - stap 1 maakt alle tabellen aan
   - stap 2 maakt het eerste beheerdersaccount aan
5. Verwijder daarna `install.php`.
6. Meld je aan en voeg via **Instellingen → Gebruikers** je collega's toe.

Liever handmatig? Voer dan `schema.sql` uit in phpMyAdmin en open daarna `install.php` voor het beheerdersaccount.

## Rollen

| Rol | Kan |
| --- | --- |
| Beheerder | alles, inclusief gebruikers, bedrijfsgegevens en e-mailteksten |
| Planner | taken aanmaken, bewerken, verwijderen, herinneringen sturen, team bekijken |
| Medewerker | enkel eigen taken bekijken, status aanpassen, bevestigen en foto's toevoegen |

Er blijft altijd minstens één beheerder over; je kunt jezelf niet verwijderen of deactiveren.

## Adres zoeken en kaart

Vul in `config.php` twee Google-sleutels in:

- `maps.browser_key` — voor de kaart in de browser; beperk deze tot je eigen domein
- `maps.server_key` — voor het zoeken van adressen via de server; zet de beperking op "Geen" of op IP-adres

Zonder deze sleutels werkt de app gewoon, alleen zonder kaart en adres zoeken.

## Pushmeldingen

1. Maak een Firebase-project en zet Cloud Messaging aan.
2. Download het service-accountbestand (JSON) en zet het **buiten** de webmap; verwijs ernaar met `firebase.service_account_file`.
3. Vul ook de web-API-sleutel, de app-id en de VAPID-sleutel in.
4. Gebruikers zetten meldingen aan met het belletje op de planningspagina. Dat moet in een eigen tabblad (niet in een ingebed venster).

## Meldingen bundelen (na 1 uur)

Als een planner taken toewijst, vertrekt er niet meteen een bericht. De taken komen in een wachtrij
en worden **een uur later** samen in één e-mail en één pushmelding verstuurd. Voegt de planner binnen
dat uur nog taken toe voor dezelfde medewerker, dan gaan die mee in hetzelfde overzicht.
Enkel taken die dan nog **niet bevestigd** zijn, worden gemeld.

Zet daarvoor een cronjob op die elke 5 à 10 minuten loopt:

```text
*/5 * * * * php /pad/naar/werkplanning/cron.php >/dev/null 2>&1
```

Kun je geen cronjob op de server zetten? Vul dan `cron_key` in `config.php` in en laat een externe
dienst elke 5 minuten deze URL opvragen:

```text
https://jouwdomein.be/cron.php?key=JOUW_CRON_SLEUTEL
```

De wachttijd pas je aan met `digest.delay_minutes` in `config.php` (standaard 60 minuten).

## Bevestigen met één klik

In elke taak-e-mail staat per taak een bevestigingslink. De medewerker klikt die aan en de taak is
meteen bevestigd — zonder aanmelden en zonder de app te openen. Er verschijnt enkel een kort venstertje
dat vanzelf weer sluit. De link is uniek ondertekend per taak en per medewerker en werkt maar zolang de
taak op die persoon staat en nog niet bevestigd is.

Gebruik in je eigen e-mailteksten de plaatshouder `{{bevestig_link}}`.

## E-mails

Alle teksten staan onder **Instellingen → E-mails** en gebruiken plaatshouders:
`{{naam}}`, `{{taak}}`, `{{datum}}`, `{{tijd}}`, `{{adres}}`, `{{link}}`, `{{bevestig_link}}`, `{{bedrijf}}`.
Het overzichtsbericht (**Nieuwe taken (overzicht)**) gebruikt daarnaast `{{aantal}}` en `{{takenlijst}}`.
Met de knop **Testbericht sturen** controleer je meteen of je SMTP-gegevens kloppen.

## Mapstructuur

```text
index.php                 front controller (?page= en ?api=)
api.php                   alle API-acties (JSON)
cron.php                  verstuurt de gebundelde meldingen (cronjob)
confirm.php               bevestigen met één klik vanuit een e-mail
install.php               installatie in twee stappen
photo.php                 foto's uitserveren met rechtencontrole
schema.sql                database + standaardteksten
config.example.php        voorbeeldconfiguratie
.htaccess                 Apache-instellingen
includes/                 bootstrap, database, sessie, e-mail, meldingen, layout
pages/                    de schermen (planning, kalender, taak, team, instellingen, aanmelden)
assets/                   stijlen en scripts
```

## Veiligheid

- Wachtwoorden worden gehasht met `password_hash()`
- Elk formulier en elke API-oproep is beveiligd met een CSRF-token
- Alle databasevragen gaan via voorbereide queries
- Foto's staan buiten de webmap en worden enkel getoond aan wie de taak mag zien
- Zet `config.php` niet in een publieke Git-repository

## Back-up

Maak regelmatig een back-up van de database én van de map met foto's.

## Berichten & wachtrij (vanaf 1.5.7)

Onder **Instellingen → Berichten** zie je als beheerder:

- de **wachtrij** met taakmeldingen die nog moeten vertrekken (nu versturen of annuleren);
- alle verstuurde **e-mails en pushmeldingen**, met mislukte berichten en de foutmelding;
- een knop **Opnieuw proberen** per mislukt bericht (veilig: geen dubbele verzending, max. 5 pogingen);
- wanneer een e-mail **geopend** is. Dit werkt via een onzichtbare afbeelding en enkel als de ontvanger afbeeldingen toelaat.
  Wil je dit uitzetten? Zet `'mail_tracking' => false` in `config.php`.

De nieuwe tabel wordt automatisch aangemaakt; je hoeft niets aan de database te doen.

## 1.5.8
- Notificaties overzichtelijker: titel, tekst en tijd op aparte regels, icoon per soort, ongelezen-markering en sluitknop.


## 1.6.2

- Spellingscontrole en autocorrectie (Nederlands) op titel en omschrijving in het taakvenster.

## 1.6.1

- Meldknop heeft nu een moersleutel-met-plus icoon en, voor planners, een teller met openstaande meldingen.
- Planners zien en plannen meldingen in via het venster achter de meldknop; ze staan niet meer in de lijst met losse taken.
- Een nieuwe melding maken kan voor planners via de knop "Nieuwe melding maken" in hetzelfde venster.

## 1.6.0
- Nieuwe knop **Melden** in de bovenbalk: elke medewerker kan iets melden dat stuk is of moet gebeuren, met titel, toelichting en tot 6 foto's (camera of galerij; foto's worden verkleind voor verzenden).
- Planners krijgen een melding (in de app en via push) en zien de meldingen bovenaan de losse taken, met foto's en wie het meldde.
- Met **Inplannen** kiest de planner een dag, uren en medewerker: er wordt een gewone taak van gemaakt, omschrijving en foto's gaan mee. De melder krijgt bericht dat het ingepland is.
- Medewerkers zien hun eigen meldingen en de status (ingepland / afgehandeld).
- De database wordt automatisch bijgewerkt (kolommen in `todo_items`, nieuwe tabel `todo_photos`).

## 1.5.9
- Pushmeldingen verschijnen niet meer dubbel: de server stuurt alleen data, de service worker toont één melding met een vaste `tag` (zelfde taak = melding vervangen).
- Bij het (opnieuw) activeren van meldingen worden oude tokens van dezelfde browser automatisch verwijderd.

## Wijzigingen 1.8.4
- "Nog te bevestigen": strakkere weergave met dagscheiding, samenvatting en alleen de medewerkers die nog moeten bevestigen.
- Herinneren per taak of voor iedereen tegelijk, met keuze uit e-mail, pushmelding, e-mail + push of Telegram.
- Toont wanneer en via welk kanaal er laatst herinnerd is (max. 3 per taak per dag, 15 min wachttijd).

## Wijzigingen 1.8.5
- Nieuwe taken vragen standaard geen bevestiging meer. Met de schakelaar "Bevestiging vragen aan medewerkers" zet je het per taak aan.
- Foto's toevoegen of maken met de camera rechtstreeks in het taakformulier (via de link "Foto's toevoegen").
- Lopende taken die al op bevestiging wachtten blijven ongewijzigd.

### 1.8.22 (2026-10-16)
- Avant en klepelmaaier: tellers tot op de minuut, weergave als "3 u 40 min", en tijdens een sessie lopen urenteller en resterend onderhoud live mee.

## Wijzigingen 1.8.21
- Avant: urenteller-uitlezing via AI stuurt de sleutel nu via de header (werkt met AIza- en AQ.-sleutels), probeert automatisch een ander Gemini-model bij code 404 en toont de echte foutmelding van Google.

## Wijzigingen 1.8.20
- Geïnstalleerde app (PWA): onderkant en Android-navigatiebalk in het huisstijlgroen, zodat de Android-knoppen goed zichtbaar zijn.

## Wijzigingen 1.8.19
- Avant: herstelde JavaScript-fout ("can't access lexical declaration 'sess'") die verscheen na het bewaren van de AI-sleutel en bij het vernieuwen van de pagina.

## Wijzigingen 1.8.18

- Avant: foto van de urenteller laten uitlezen met Google Gemini (gratis sleutel, in te stellen via de knop "AI-sleutel" op de Avant-pagina, alleen beheerder).
- Avant: klepelmaaier als onderdeel met eigen urenteller en onderhoud elke 8 u; schakelaar "Met klepelmaaier" bij Start.
- Avant-pagina: nettere uitlijning en betere gsm-weergave; logboek toont foto en onderdeel.

## Wijzigingen 1.8.17

- Vaste taken in de planning hebben nu een selectievakje: direct afvinken (of terug openzetten), net als de andere taken.

## Wijzigingen 1.8.16
- Kalender: knop met fullscreen-icoontje om de kalender over de volledige paginabreedte te zetten (nogmaals tikken of Esc zet alles terug). De keuze wordt per account onthouden.

## Wijzigingen 1.8.14
- Planning: nieuw ingeklapt blok "Achterstallig" bij vandaag met taken van vorige dagen die nog niet afgewerkt zijn. Nieuwe achterstallige taken worden opvallend aangeduid tot je het blok openklapt.
- Planners: knop "Niet afgehandeld" met venster om taken af te ronden, naar vandaag/morgen te verplaatsen of een herinnering te sturen.

## Wijzigingen 1.8.15
- Foto's: bij meerdere foto's bladeren in het grote beeld met pijltjes, pijltoetsen of vegen (met teller "2 / 3").
- Aanduiding tekenen op een foto (pijl, cirkel of pen, in 4 kleuren, met ongedaan maken) bij het toevoegen aan een taak of melding.

## 1.8.51
- Zoeken in de bovenbalk (vergrootglas of Ctrl+K): taken, losse taken, medewerkers, meldingen en Avant-ritten, met filterknopjes, slim typen (bv. "vincent morgen"), recente zoekopdrachten en snelle acties.
