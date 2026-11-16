# Snelle invoer leesbaar maken + vensters sluiten en knoppen goed zetten (v1.8.30)

Je screenshots tonen versie 1.8.28. Versie 1.8.29 loste een deel al op. Deze versie maakt het grondig af.

## 1. Pagina Snelle invoer, veel beter leesbaar
- Elke regel wordt een duidelijke kaart:
  - titel vet en groot;
  - omschrijving in normale, donkergrijze tekst, tot 2 regels, met "Meer tonen" om alles te lezen;
  - onderaan kleine labels: "3× gebruikt", "laatst 15 okt 2026", "Vastgezet", "Verborgen", "Eigen".
- Vastgezette voorstellen krijgen een groen randje links en staan bovenaan.
- Knoppen worden kleiner en rustiger: "Bewerken" als knop, vastzetten en verbergen als icoonknop met uitleg. "Vastzetten" verandert in "Losmaken" en "Verbergen" in "Tonen".
- Op een smalle telefoon komen de knoppen onder de tekst.
- Er komt een teller ("24 voorstellen") en een melding als er niets gevonden wordt.

## 2. Venster sluiten door ernaast te klikken
- Werkt voor elk venster, ook "Nieuw voorstel": de eerste klik ernaast laat het venster kort oplichten, de tweede klik sluit het.
- Escape sluit ook het bovenste open venster.
- Het venster "Nieuw voorstel" krijgt een eigen kruisje en een correcte kop.

## 3. Vergrootknop en kruisje, in elk venster
- Rechtsboven komt één vast knoppenbalkje: eerst vergroten, dan sluiten. Beide knoppen zijn even groot, goed zichtbaar en hebben ruimte ertussen.
- Het balkje blijft staan tijdens het scrollen.
- Een kruisje dat er al stond, wordt naar dit balkje verplaatst, zodat er nooit twee kruisjes zijn.
- Het sleephoekje staat altijd volledig binnen het venster.
- Ik controleer al deze vensters: Meldingen, Nieuwe melding, Inplannen, Nieuwe taak, Taak bewerken, Nieuw voorstel, de vensters bij Terugkerend en Instellingen, Avant en Account.

## Technisch
- `instellingen.js` renderTpl: nieuwe opmaak met `.tpl-card`, chips (`.tpl-chip`), uitklapknop, icoonknoppen met `title`/`aria-label`, teller en lege staat. In tplDialog komen `.modal-head` en `.modal-close`.
- `app.css`: nieuwe tpl-stijlen met `--foreground`/`--muted-foreground`, accentrand voor vastgezette voorstellen en een mobiele layout. De oude `.modal-size`/`.modal-close` absolute regels worden binnen `.modal-tools` volledig opgeheven. `.modal` krijgt `padding-top` zodat de sticky balk de kop niet overlapt. De grip komt op `position:sticky; bottom:0` binnen de padding.
- `app.js`: de enhance-observer draait ook voor vensters die later worden toegevoegd (MutationObserver op body, idempotent via een data-flag). Hij verplaatst elke bestaande `.modal-close` in de modal naar de balk. Sluiten met backdrop en Escape loopt via één gedeelde handler die `bd.remove()` doet.
- Playwright-controle op een statische testpagina met elk venstertype: positie van de knoppen voor en na scrollen, sluiten na twee klikken en leesbaarheid van de lijst (screenshot).
- `version.php` → 1.8.30, `werkplanning-v1.8.30.zip` in Files, `roadmap.md` bijwerken.
