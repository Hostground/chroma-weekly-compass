# Meldingsvoorkeuren overzichtelijker maken (v1.8.72)

## Hoe het eruit komt te zien

Eén compacte tabel. Elke melding krijgt één regel en elk kanaal een vaste kolom. Zo past alles op een telefoonscherm, zonder grote groene knoppen die over twee regels lopen.

```text
Meldingen                      ✉     📱     ✈
                             E-mail Push Telegram
Alles                          [●]   [●]    [○]
──────────────────────────────────────────────
VOOR MIJ
Nieuwe taak voor mij           [●]   [●]    [●]
  Als iemand je een taak geeft
Herinnering om te bevestigen   [●]   [○]    [●]
  Als je een taak nog niet bevestigde
Avant onderhoud nodig          [●]   [●]    [○]
──────────────────────────────────────────────
ALLEEN VOOR PLANNERS
...
```

- **Kolommen bovenaan** met een icoon en een korte naam (E-mail, Push, Telegram). Die blijven zichtbaar tijdens het scrollen.
- **Kleine schakelaars** (aan = groen, uit = grijs), mooi onder elkaar uitgelijnd. Zo zie je in één oogopslag wat aan staat.
- **Rij "Alles"** bovenaan zet een hele kolom in één keer aan of uit.
- **De uitleg staat meteen onder de naam** in kleine grijze tekst. Het "i"-knopje is dan niet meer nodig.
- **Kanaal niet beschikbaar** (bijv. Telegram nog niet gekoppeld): de kolom is grijs. Eén korte regel onder de tabel zegt waarom, met een knop "Telegram koppelen" die naar het koppelblok springt.
- **Groepen** ("Voor mij" en "Alleen voor planners") krijgen een duidelijke tussentitel.
- De lange uitlegtekst bovenaan wordt één korte zin: "Wijzigingen worden meteen bewaard."
- Na elke wijziging verschijnt kort "Bewaard ✓" naast de titel.

## Technische details
- `pages/account.php`: de `$rowsHtml` en de kop worden herschreven tot een CSS-grid (`grid-template-columns: 1fr repeat(3, 3.25rem)`). De hint komt als `<small>` onder de naam, met een rij "Alles" die `.np-all`-schakelaars per kanaal bevat. Een uitgeschakeld kanaal krijgt `.is-off` op de kolom en een melding onder de tabel.
- Dezelfde `.np-switch`-inputs met `data-kind` en `data-channel` blijven bestaan, zodat het opslaan in `assets/account.js` hetzelfde blijft. `.np-all` wordt een checkbox: aan als alle schakelaars in die kolom aan staan, en de stand wordt bijgewerkt na elke wijziging. Er komt ook een kleine "Bewaard ✓"-melding. De tooltip-code voor `.np-tip` verdwijnt.
- `assets/app.css`: de pil-stijlen uit v1.8.69 (`.np-pill`, `.np-pills` en de oude `.np-head`) worden vervangen door de nieuwe tabel. De kopregel krijgt `position: sticky`.
- `version.php` gaat naar 1.8.72, met een nieuwe zip `werkplanning-v1.8.72.zip` in Files. Ook `roadmap.md` wordt bijgewerkt.
- Controle: een testpagina op 366 px breed met Playwright, plus een PHP-syntaxcontrole.
