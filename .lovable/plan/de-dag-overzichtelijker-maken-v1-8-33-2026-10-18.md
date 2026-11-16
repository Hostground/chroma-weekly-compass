# De dag overzichtelijker maken (v1.8.33)

Doel: in één oogopslag zien wat de planner voor vandaag heeft ingepland. Vaste en extra taken blijven zichtbaar, maar komen op de tweede plaats.

## Indeling per dag (drie lagen)

```text
+------------------------------------------------+
| Zondag 18 oktober   [Vandaag]                  |
+------------------------------------------------+
| INGEPLAND VANDAAG (2)          groot, groene   |
|  ▌ Draad stuk merries      Hele dag            |
|  ▌ Demo (Vincent)   [Bevestigd]  [Afronden]    |
+------------------------------------------------+
| Vaste / extra taken (4)        [+ Taak]        |
|  1 ☐ 's Morgens spelt en supplementen   Jij    |
|  2 ☐ Controle elektriek hengsten        Jij    |
|  ☐ ... (Hele team)                             |
|  > Afgerond (5)                                |
+------------------------------------------------+
| > Achterstallig (4)          ingeklapt          |
+------------------------------------------------+
```

1. **Ingepland vandaag** (bovenaan, altijd open)
   - Grotere kaarten met een dikke gekleurde rand links, grotere titel, tijd rechts duidelijk zichtbaar.
   - Status (Gepland / Bevestigd / Afgerond) als duidelijke label; afgeronde taken worden grijs en zakken naar onderen in dit blok.
   - Lege dag: korte melding "Geen ingeplande taken vandaag".
2. **Vaste / extra taken** (daaronder, rustiger)
   - Compactere regels, kleinere tekst, lichte achtergrond.
   - Eigen taken van de medewerker eerst, daarna "Hele team"; binnen elke groep de bestaande volgorde/prioriteit van de planner.
   - Het invoerveld en "Lijst plakken" verdwijnen achter een knop **+ Taak** (alleen planner); klik opent het veld, Escape of opslaan sluit het.
   - "Afgerond" blijft ingeklapt onderaan.
3. **Achterstallig** blijft onderaan en standaard ingeklapt.

## Technische details
- `reference/werkplanning-php/assets/planning.js`: dagweergave opbouwen in drie secties (`.day-planned`, `.day-extra`, `.day-overdue`); sortering vaste taken: `assignee_id === huidige gebruiker` eerst, dan team.
- Invoerblok (`.todo-add`) standaard verborgen, toggle-knop `#todo-add-toggle` in de kop van het vaste-takenblok.
- `assets/app.css`: stijlen voor `.day-planned .task-card` (groter, rand links) en compacte `.day-extra` regels; mobiel getest.
- `version.php` naar 1.8.33, `werkplanning-v1.8.33.zip` in Files, roadmap bijwerken.
