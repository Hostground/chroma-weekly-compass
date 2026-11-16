# Wachtrij-statusbakje voor afwezigheidsmails (v1.10.19)

## Wat je ziet
- Rechtsonder op elke pagina een klein donker bakje in terminalstijl (monospace, groene tekst), bv. `> mailq: 3 · 12:41`.
- Dicht: beknopte info (aantal mails + aftelling tot de eerstvolgende).
- Bij hover (of tik op gsm) schuift het met een vloeiende animatie horizontaal open (vastgezet aan de rechterrand, dus het groeit zijwaarts) naar uitgebreide info: per bundel medewerker, aantal afwezigheden, actie (nieuw/gewijzigd) en eigen aftelling.
- Alleen zichtbaar voor beheerders. Is de wachtrij leeg, dan is het bakje verborgen.
- Ververst elke 30 seconden; de aftelling loopt elke seconde. Staat iets over tijd, dan toont het `wacht op cron` zodat duidelijk is dat de achtergrondtaak niet draait.

## Technisch
- `includes/absence-mail.php`: nieuwe pure functie `absence_queue_summary(array $rows, DateTimeImmutable $now)` die rijen groepeert per indiener (aantal, vroegste `send_after`, seconden resterend); getest in `tests/absence-mail.test.php`.
- `api.php`: actie `absence_queue_status`, alleen voor admins (403 anders), geeft `{count, next_send_at, groups[]}` met UTC-tijden.
- `assets/mail-queue.js` + stijlen in `assets/app.css` (fixed bottom-right, boven tabbalk op mobiel, respecteert safe-area). Script alleen geladen in `layout_footer` voor admins.
- `version.php` en service worker naar 1.10.19, zip `werkplanning-v1.10.19.zip` in Files.
