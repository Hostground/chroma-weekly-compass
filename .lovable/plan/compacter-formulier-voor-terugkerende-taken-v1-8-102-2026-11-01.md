# Compacter formulier voor terugkerende taken (v1.8.102)

Keuzes die je vaak leeg laat, worden ingeklapt tot één regel. Je klapt ze open als je ze nodig hebt. Zijn ze al ingevuld (bij bewerken), dan staan ze meteen open.

## Wat verandert

- **Op welke dagen?** wordt een regel "Dagen: zelfde dag als startdatum ›". Tik je erop, dan verschijnen ma–zo. Met dagen gekozen toont de regel bv. "Dagen: ma, wo, vr".
- **Enkel in deze maanden** wordt een regel "Maanden: het hele jaar ›". Tik je erop, dan verschijnen de 12 maanden. Met maanden gekozen: "Maanden: apr – sep".
- **Omschrijving**: eerst een link "+ Omschrijving toevoegen"; het tekstvak verschijnt pas na tikken (of als er al tekst staat).
- **Starttijd en duur** blijven verborgen zolang "Vast uur" uit staat (dat werkt al zo).
- **Bevestiging, meldingen en maandoverzicht** komen samen onder een ingeklapte regel "Meer opties", met een korte samenvatting (bv. "Bevestiging aan · melding uit"). De lange uitleg bij elk vinkje wordt korter.
- De dagenkeuze blijft alleen zichtbaar bij de periode "weken" (zoals nu).

Er verandert niets aan wat er bewaard of ingepland wordt.

## Technisch
- `assets/terugkerend.js`: dagen, maanden en extra opties in `<details>` met een samenvatting die live bijwerkt; `open` als er al waarden staan. Omschrijving achter een knop.
- `assets/app.css`: stijl voor de ingeklapte regels (zelfde look als de groepstitels).
- `version.php` → 1.8.102, nieuwe zip in Files.
