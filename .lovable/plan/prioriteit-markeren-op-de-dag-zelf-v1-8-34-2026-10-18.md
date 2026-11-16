# Prioriteit markeren op de dag zelf (v1.8.34)

Doel: de planner kan elke taak van vandaag (ingeplande, vaste of extra taak) als **Prioriteit** markeren. Zo'n taak springt meteen in het oog door een bewegende rode gloed rond de rand, in de stijl van AI-apps.

## Wat je ziet
- Op elke taak van vandaag staat een kleine knop met een vlag (alleen voor de planner). Klik je erop, dan zet je de prioriteit aan of uit.
- Een taak met prioriteit:
  - krijgt een rode rand met een gloed die langzaam rondloopt (een draaiend kleurverloop in rood en roze tinten),
  - krijgt het label **Prioriteit**,
  - staat bovenaan in zijn eigen blok (ingepland of vaste/extra).
- De medewerker ziet de gloed en het label, maar kan de prioriteit niet aanpassen.
- Is de taak afgerond, dan stopt de animatie en blijft er alleen een rustige rode rand over.
- Bij mensen die "minder beweging" hebben ingesteld op hun toestel staat er een vaste rode rand in plaats van de animatie.
- De bestaande nummers 1, 2, 3 (volgorde) blijven gewoon staan.

```text
 ╭━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━╮  <- rode gloed loopt rond
 ┃ [Prioriteit] Draad stuk merries    ┃
 ┃ Demo (Vincent)        Hele dag  ⚑  ┃
 ╰━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━╯
```

## Technische details
- Database: kolom `is_priority TINYINT(1) NOT NULL DEFAULT 0` op `tasks` en `todo_items`; automatisch toegevoegd via een `ensure_priority_columns()`-functie (zoals de bestaande ensure-functies) en in `schema.sql`.
- `api.php`: veld meegeven in de takenlijst en de todo-lijst; nieuwe POST-acties `task-priority` en `todo-priority` (`{id, on}`), alleen voor planners.
- `assets/planning.js`: vlagknop op ingeplande kaarten, vaste-taakregels en todo-regels van vandaag; prioriteit eerst sorteren; klasse `.is-priority`; direct opnieuw tekenen na de wijziging.
- `assets/app.css`: `.is-priority` met `::before`-rand via een `conic-gradient` en `@property --angle`-animatie (rood/roze), `box-shadow`-gloed; `.prio-label`; terugval `prefers-reduced-motion`; afgeronde taken zonder animatie.
- `version.php` naar 1.8.34, `werkplanning-v1.8.34.zip` in Files, roadmap bijwerken.
