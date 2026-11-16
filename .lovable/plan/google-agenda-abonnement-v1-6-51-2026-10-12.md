# Google Agenda-abonnement (v1.6.51)

## Wat de gebruiker krijgt
- Op de pagina "Mijn account" een nieuw blok "Google Agenda": een persoonlijke, geheime agendalink met de knoppen "Kopiëren", "Toevoegen aan Google Agenda" en "Nieuwe link maken" (de oude link werkt dan niet meer).
- Korte uitleg: Google Agenda > Andere agenda's > + > Via URL > link plakken.
- Medewerkers zien hun eigen taken. Planners en beheerders zien alle taken, met de naam van de medewerker in de titel.
- Elke taak verschijnt met titel, tijd (of als hele dag als er geen vast tijdstip is), locatie/omschrijving en een link terug naar de taak. Afgewerkte taken krijgen een ✓ in de titel.
- Periode: 30 dagen terug tot 180 dagen vooruit, inclusief de geplande terugkerende taken.
- Let op: Google ververst geabonneerde agenda's zelf, meestal om de paar uur. Wijzigingen zijn dus niet meteen zichtbaar.

## Technische details
- `includes/calendar.php`: `ensure_calendar_columns()` voegt `users.calendar_token VARCHAR(64)` toe; `calendar_token($userId)` maakt een token aan met `bin2hex(random_bytes(24))`; `calendar_feed_url()`; `calendar_build_ics($user)` maakt een RFC 5545-bestand (VCALENDAR, X-WR-CALNAME "Werkplanning", VEVENT met UID `task-{id}@host`, DTSTART/DTEND in UTC of als DATE, met escaping en regels die na 75 tekens worden afgebroken).
- `ical.php` (publiek eindpunt): `?t=token` zoekt een actieve gebruiker met een overeenkomende token via `hash_equals`; bij een ongeldige token volgt 404. Het eindpunt stuurt `Content-Type: text/calendar; charset=utf-8`, zonder sessie of login.
- `api.php`: actie `account-calendar-reset` maakt een nieuwe token voor de ingelogde gebruiker.
- `pages/account.php` en `assets/account.js`: het nieuwe blok. "Toevoegen" opent `https://calendar.google.com/calendar/r?cid=` met de webcal-URL.
- Ophalen van taken: de bestaande takenquery, gefilterd op `user_id` voor medewerkers en zonder filter voor planners en beheerders.
- `version.php` wordt 1.6.51 en de update komt in `werkplanning-v1.6.51.zip` in Bestanden.
