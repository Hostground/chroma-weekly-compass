# Tikklok in de bovenbalk met lopende timer (v1.8.71)

## Wat verandert er voor de gebruiker
- **Bij het begin van de dag** (nog niet ingetikt): de Strobbo-tikklok opent als venster over het scherm, met de knop **"Ingetikt"**. Na die tik sluit het venster helemaal. Er blijft dan **niets** meer op de planningpagina staan.
- **Na het intikken** staat in de bovenbalk, naast het vergrootglas, een klein groen klokje met een **oplopende timer** (bijv. `2:14`). Die telt vanaf het moment waarop op "Ingetikt" werd getikt. Dit werkt op alle pagina's en toestellen.
- **Tik op de timer**: de tikklok opent opnieuw als venster, nu met de knop **"Uitgetikt"**. Na die tik stopt de timer en wordt het klokje grijs met de totale tijd van die dag.
- Wie per ongeluk sluit: het venster heeft altijd een kruisje en een knop "Openen in nieuw venster".
- Medewerkers bij wie "Moet intikken" uit staat, zien niets.

## Technische details
- `clock_confirms` krijgt een kolom `clocked_out_at DATETIME NULL`, die bij het laden automatisch wordt toegevoegd (zelfde aanpak als bij andere kolommen). Het intiktijdstip is `confirmed_at` (UTC).
- `includes/tikklok.php`: `tikklok_state($userId)` geeft `{needed, in_at, out_at}` terug; `tikklok_clock_out()` erbij.
- `api.php`: `tikklok-done` (intikken) blijft bestaan, `tikklok-out` komt erbij en geeft beide de nieuwe status terug.
- `includes/layout.php`: in `topbar-right` een knop `data-tik-open` met timer, alleen bij het recht `tikklok`. De status gaat mee via `window.TIKKLOK`, met een nieuw script `assets/tikklok.js` in de footer.
- `assets/tikklok.js`: modaal venster met iframe, telt elke seconde/minuut op, opent automatisch als er vandaag nog niet is ingetikt (alleen op de planning), en sluit met Escape of een klik ernaast.
- Het kaartblok en het script van v1.8.70 worden verwijderd uit `pages/planning.php`. Daardoor is de oorzaak weg dat de kaart bleef staan: na "Ingetikt" klapte alleen het venster in, niet het hele blok. De bijbehorende CSS wordt vervangen door stijlen voor `.tik-btn` en `.tik-modal`.
- `version.php` gaat naar 1.8.71, met een nieuwe zip `werkplanning-v1.8.71.zip` in Files. Ook `roadmap.md` wordt bijgewerkt.
