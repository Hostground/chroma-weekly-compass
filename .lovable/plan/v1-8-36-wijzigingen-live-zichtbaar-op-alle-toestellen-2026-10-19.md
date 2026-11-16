# v1.8.36 — Wijzigingen live zichtbaar op alle toestellen

## Wat de gebruiker merkt
- Voltooit iemand een taak op zijn gsm, dan ziet de pc dat binnen enkele seconden, zonder te herladen.
- Geldt voor Planning (dag/week), Kalender, losse/vaste taken, prioriteit, toewijzingen en nieuwe/verwijderde taken.
- Komt een tabblad of app terug op de voorgrond, dan wordt direct ververst.
- Klein meldinkje "Bijgewerkt" bij een wijziging van iemand anders; een open venster of half ingevuld formulier wordt niet overschreven (verversen wacht tot het venster dicht is).
- Weinig belasting: alleen een heel kleine controle, volledige gegevens pas ophalen als er echt iets veranderd is.

## Werking: slimme lichte heartbeat
1. Elke wijziging op de server (taak, vaste taak, losse taak, prioriteit, planning) verhoogt één teller "laatste wijziging".
2. Heartbeat: elk open scherm vraagt alleen die teller op (een paar bytes, geen database-query).
3. Slim tempo: elke 4 s vlak na activiteit, rustig oplopend naar 15 s als er niets gebeurt; 60 s als het tabblad verborgen is; direct bij terugkeren naar het tabblad of herstel van internet; trager bij serverfouten.
4. Eén heartbeat per toestel: meerdere open tabbladen delen hem (BroadcastChannel), zodat de server niet dubbel belast wordt.
5. Is de teller hoger dan bekend, dan herlaadt het scherm zijn gegevens en tekent opnieuw.
6. Bonus: bij een push-melding (bestaand Firebase-systeem) direct verversen.

## Technische details
- `includes/helpers.php`: `bump_change()` schrijft microtime naar `storage/changes.json` (atomic write, geen DB-migratie); `get_change()`.
- `api.php`: `bump_change()` aanroepen na elke schrijvende actie op tasks/todo_items/recurring/planning; nieuwe lichte GET-actie `changes` → `{v}` (ingelogd vereist, geen sessie-lock: `session_write_close()`).
- `assets/app.js`: gedeelde `APP.live` poller (visibilitychange, backoff bij fout, pauze als `.modal[open]` of focus in invoerveld) die event `app:changed` verstuurt; eigen wijzigingen tellen niet als "van iemand anders".
- `assets/planning.js`, `assets/kalender.js`, `assets/avant.js`: luisteren op `app:changed` en roepen hun bestaande `load()` aan; vaste 30/45 s-intervallen vervallen.
- `sw.js`: bij push `postMessage` naar open vensters → `app:changed`.
- version.php → 1.8.36, werkplanning-v1.8.36.zip in Files, roadmap.md bijwerken.
- Niet te testen op een live site; statische checks + nagebouwde pagina.
