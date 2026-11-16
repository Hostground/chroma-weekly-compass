# Terugkerende taken: bulk bewerken + starttijd optioneel (v1.8.97)

## 1. Starttijd optioneel (standaard uit)
- In het venster "Terugkerende taak" komt een schakelaar **"Vast uur"**, standaard uit.
- Uit: de velden Starttijd en Duur verdwijnen. Ingeplande taken worden dan **hele-dag-taken**. Ze tonen geen uur meer in de planning en de kalender, net zoals gewone hele-dag-taken nu.
- Aan: Starttijd en Duur verschijnen zoals vandaag.
- Bestaande terugkerende taken krijgen bij de update allemaal "geen vast uur". Wie een uur nodig heeft, zet het per taak of in bulk terug aan.
- In de lijst verdwijnt "· 08:00" achter de herhaling als er geen vast uur is.
- Taken die al ingepland staan, blijven zoals ze zijn. Enkel nieuw ingeplande taken volgen de nieuwe instelling.

## 2. Bulk bewerken
- Elke rij in de lijst krijgt een selectievakje. Bovenaan staat "Alles selecteren", ook per categorie.
- Zodra iets geselecteerd is, verschijnt onderaan een vaste balk: "3 geselecteerd · Bewerken · Pauzeren · Activeren · Verwijderen · Annuleren".
- **Bewerken** opent een venster waarin je enkel aanvinkt wat je wil wijzigen. De rest blijft ongewijzigd:
  - Medewerker(s)
  - Categorie
  - Vast uur aan/uit (+ starttijd en duur)
  - Status (actief / concept / gepauzeerd)
  - Bevestiging vereist, Verwittigen, In maandoverzicht
- Verwijderen vraagt eerst om bevestiging met het aantal taken.
- Na het opslaan worden de taken meteen opnieuw ingepland, en een melding toont hoeveel taken aangepast zijn.

## Technische details
- `recurring_tasks`: nieuwe kolom `all_day TINYINT(1) NOT NULL DEFAULT 1`, toegevoegd in `ensure_recurring_tables()` (ALTER als ze ontbreekt). Bestaande rijen krijgen 1.
- `recurring_generate`: bij `all_day=1` worden starts/ends gezet op `day_start_hour`–`day_end_hour` uit de instellingen. Zo herkent `task_is_all_day()` ze automatisch. De duur wordt dan genegeerd. Afwezigheidscontrole blijft ongewijzigd.
- `recurring_clean_input` / `recurring_row_out`: `all_day` wordt meegestuurd. `describe()` laat het uur weg als `all_day` aanstaat.
- Nieuw API-endpoint `recurring-bulk` (enkel planners en beheerders, met CSRF-controle): `{ ids:[], action:'update'|'status'|'delete', fields:{...} }`. Werkt enkel de opgegeven kolommen bij uit een whitelist, in één transactie. Daarna draait `recurring_generate` voor de actieve taken.
- `assets/terugkerend.js`: selectiestatus, actiebalk, bulk-venster. In `assets/app.css`: actiebalk (sticky, past op gsm).
- `version.php` gaat naar 1.8.97, met een nieuwe `werkplanning-v1.8.97.zip` in Files.
