# Vensters: leesbare tekst, sluiten en vergroten (v1.8.29)

## Problemen
1. Instellingen → Snelle invoer: de omschrijving en "x× gebruikt · laatst …" zijn bijna onzichtbaar (lichte achtergrondkleur gebruikt als tekstkleur).
2. Het venster "Nieuw voorstel" sluit niet na twee keer naast het venster klikken; dat venster reageert zelf niet op klikken ernaast.
3. De vergrootknop (⤢) staat in alle vensters los bovenaan, vaag en tegen het kruisje aan. In lange vensters zoals Meldingen schuift hij mee weg, terwijl het kruisje blijft staan. Het sleephoekje rechtsonder valt soms half buiten het venster.

## Oplossing
- Snelle invoer: omschrijving en gebruiksregel in de gewone grijze tekstkleur; omschrijving op maximaal twee regels.
- Tweede klik naast een venster sluit voortaan elk venster.
- Vergrootknop en kruisje komen samen in één vast knoppenbalkje rechtsboven, met dezelfde grootte en duidelijke ruimte ertussen. Het balkje blijft staan tijdens scrollen. Vensters zonder kruisje krijgen er een.
- Sleephoekje vast rechtsonder in het venster, altijd zichtbaar.
- Gecontroleerd op alle vensters: nieuwe taak, meldingen, inplannen, voorstel, instellingen- en terugkerende vensters, Avant.
- Versie 1.8.29 en update-pakket klaarzetten; taken noteren in de takenlijst.

## Technisch
- `assets/app.css`: `.tpl-desc`/`.tpl-meta` naar `var(--muted-foreground)`, 2-regel clamp. Nieuwe `.modal-tools` (sticky top, float right, z-index, achtergrond, gap) met `.modal-size` en `.modal-close` als gelijke 2rem-knoppen; oude absolute posities en `.report-modal .modal-close` sticky-regel opheffen; `.modal-head` padding afstemmen. `.modal-grip` sticky bottom-right binnen de padding.
- `assets/app.js` (blok 1.6.28 `enhance`): maak `.modal-tools`, verplaats bestaande directe `.modal-close` erin (listeners blijven werken), anders kruisje toevoegen dat de backdrop verwijdert; voeg toe als eerste kind van `.modal`.
- `assets/app.js` (bounce-blok 1.8.8): bij de tweede klik `setTimeout(() => bd.isConnected && bd.remove())`.
- Playwright-controle op een statische testpagina met app.css/app.js: venster openen, scrollen, knoppen-positie en sluiten na twee klikken.
- `version.php` → 1.8.29, `werkplanning-v1.8.29.zip` in Files; regels in `roadmap.md`.
