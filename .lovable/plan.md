# v1.10.32 — "Ingepland door" en vragen over een taak

## 1. Zien wie de taak heeft ingepland
- Op de taakpagina komt rechtsboven in het eerste kaartje (de lege plek naast "Gepland" en de categorie) een kleine, grijze tekst: *Ingepland door Jan*.
- Geen badge, geen kleur of icoon: gewoon kleine, rustige tekst. Op smalle schermen loopt die netjes rechts uit en schuift niets weg.
- Zichtbaar voor iedereen die de taak mag zien, ook medewerkers. Zonder bekende planner wordt niets getoond.

## 2. Vragen over de taak (chat op de taakpagina)
- Nieuw blok **Vragen & berichten** onder de taakinfo, in chatstijl: eigen berichten rechts, andere links, met naam en tijd.
- Invoerveld onderaan met verzendknop (Enter verstuurt, Shift+Enter nieuwe regel).
- Wie mag lezen en schrijven: de medewerkers van de taak, de planner die ze inplande, en planners/beheerders.
- Bij een nieuw bericht krijgen de anderen in het gesprek een melding (bel-icoon in de app + pushmelding indien aan). Een nieuwe meldingsoptie "Berichten over taken" in Mijn account → Meldingen, standaard aan.
- Nieuwe berichten verschijnen vanzelf (elke 15 seconden vernieuwen terwijl de pagina open is).
- In de planning krijgt een taak met ongelezen berichten een klein 💬-teken.
- Eigen bericht kan binnen 5 minuten verwijderd worden.

## Technische details
- Nieuwe tabel `task_messages` (id, task_id, user_id, body, created_at, deleted_at) + `task_message_reads` (task_id, user_id, last_read_at); aangemaakt via `ensure_task_message_tables()` in nieuw `includes/task-messages.php`.
- `api.php`: `task-messages` (GET), `task-message-send` (POST, CSRF, max 2000 tekens), `task-message-delete` (POST); toegang via `can_access_task()`.
- Ontvangers via pure functie `task_message_recipients(task, assignees, senderId)` (zonder afzender) — getest in `tests/task-messages.test.php`.
- `pages/taak.php`: kleine creator-tekst (`.task-creator`, rechts uitgelijnd in de statusrij, muted, ~0.8rem) + chatblok; `assets/task-chat.js`; stijlen in `assets/app.css`.
- `NOTIFY_KINDS` + `task_message` toevoegen; unread-vlag in de takenlijst van de planning.
- Versie 1.10.32, ZIP in Bestanden.
