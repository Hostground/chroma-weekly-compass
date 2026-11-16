# Intikken met minder handelingen

## Wat kan en wat niet
De Strobbo-tikklok draait in een venster van Strobbo zelf. Onze app mag om veiligheidsredenen niet in dat venster kijken of er knoppen indrukken. We kunnen de pincode en "OK" dus niet overslaan, en we kunnen niet lezen of Strobbo "gelukt" toont. Wat we wel kunnen: merken dat er in het Strobbo-venster getikt is, en merken dat het venster naar een nieuwe pagina gaat.

## Voorstel: automatisch registreren
1. De gebruiker opent "Intikken", tikt de pincode in en drukt in Strobbo op OK (zoals nu).
2. Onze app merkt dat er in Strobbo getikt is. Sluit de gebruiker daarna het venster (kruisje, ernaast tikken of terugknop), dan registreert de app het intikken meteen. De extra knop "Ingetikt" is dan niet meer nodig.
3. Als Strobbo na OK naar een nieuwe pagina gaat, registreert de app al vanzelf na een paar seconden. Het venster sluit dan ook vanzelf.
4. Na het registreren verschijnt kort een melding "Ingetikt om 08:02" met een knop **Ongedaan maken**, voor het geval iemand op Annuleren drukte.
5. Sluit iemand het venster zonder in Strobbo te tikken, dan gebeurt er niets.
6. Uittikken werkt op dezelfde manier.

De knop "Ingetikt ✓" blijft klein beschikbaar als reserve, voor als het automatisch herkennen een keer niet lukt.

## Beperking
De app weet niet zeker of Strobbo het intikken echt heeft aanvaard (bijvoorbeeld bij een foute pincode). Daarom is er de knop "Ongedaan maken". Een volledig automatische koppeling (zonder pincode) kan alleen als Strobbo een officiële koppeling aanbiedt. Dat moeten jullie bij Strobbo navragen.

## Technische details
- `assets/tikklok.js`: interactie detecteren via `window` `blur` terwijl `document.activeElement` het iframe is; navigaties tellen via het `load`-event van het iframe (vanaf de 2e load na interactie: na 2 s automatisch bevestigen).
- Bij sluiten met interactie: bestaande `tikklok-done` / `tikklok-out` aanroepen.
- Nieuwe API `tikklok-undo` in `api.php` + `includes/tikklok.php`: zet `in_at` of `out_at` van vandaag terug naar leeg.
- Toast met ongedaan-knop; CSS in `assets/app.css`.
- `version.php` naar 1.8.98, levering als `werkplanning-v1.8.98.zip`.
