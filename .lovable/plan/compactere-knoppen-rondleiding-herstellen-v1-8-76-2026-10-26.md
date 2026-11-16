# Compactere knoppen + rondleiding herstellen (v1.8.76)

## 1. "Te bevestigen" en "Niet afgehandeld" compacter
- Op mobiel worden het twee kleine, even brede knoppen naast elkaar op één rij, net onder de titel, met kortere tekst: "Bevestigen" en "Achterstand" (volledige naam blijft zichtbaar als tooltip/schermlezertekst).
- Het telbolletje komt rechtsboven op de knop (zoals bij het belletje) in plaats van als grote bol in de knop.
- Een teller van 0 wordt niet getoond, en de knop wordt dan rustig grijs; staat er iets open, dan krijgt de knop een kleur (rood/oranje).
- Op desktop blijven ze klein naast de downloadknop en "Nieuwe taak".

## 2. Rondleiding werkt op mobiel en bij scrollen
- Stap 1 (Welkom) toont altijd een duidelijk gecentreerde uitlegkaart; nu blijft enkel het grijze scherm over op mobiel.
- Bij hoge onderdelen (zoals de lijst taken) wordt de bovenkant in beeld gebracht in plaats van het midden, zodat het uitgelichte kader en de uitlegkaart samen op het scherm passen.
- Op mobiel staat de uitlegkaart vast onderaan het scherm (zichtbaar boven de knoppen van de gsm), zodat ze nooit buiten beeld valt.
- Tijdens de rondleiding wordt scrollen geblokkeerd; scrollt het scherm toch (bv. bij draaien), dan schuift het kader automatisch mee.
- Is een onderdeel onzichtbaar of buiten beeld, dan wordt de stap getoond als gecentreerde kaart in plaats van een leeg grijs scherm.

## Technische details
- `pages/planning.php`: korte labels in `<span class="pb-long">/<span class="pb-short">`, `aria-label` met de volledige naam; teller als badge.
- `assets/app.css`: `.pending-btn/.overdue-btn` compact (hoogte ~34px, gap, badge absoluut), mobiele rij `grid-template-columns:1fr 1fr`; `.tour-box` mobiel `left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom))`; controleren of `.card`-regels (animatie/transform/position) de `.tour-box`/`is-center` overschrijven en dit oplossen met specifiekere selectors.
- `assets/rondleiding.js`: `scrollIntoView({block:'start'})` met offset voor de bovenbalk, `place()` ook op `scroll` (passive), `body` overflow hidden tijdens de rondleiding, fallback naar gecentreerde kaart als het element buiten de viewport valt; hole-hoogte begrensd op beschikbare ruimte.
- Testen in Playwright op 390px breed en desktop: stap 1 kaart zichtbaar, elke stap kaart binnen viewport, na scrollen kader correct.
- `version.php` naar 1.8.76, `werkplanning-v1.8.76.zip` in Files.
