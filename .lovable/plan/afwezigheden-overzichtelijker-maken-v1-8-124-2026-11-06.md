# Afwezigheden: overzichtelijker maken (v1.8.124)

## Wat er nu is
Er bestaat al een pagina Afwezigheid, maar die wordt meestal geopend als venster vanuit het gebruikersmenu. Dat venster toont alles onder elkaar: het formulier (medewerker, van, tot en met, reden), daaronder één lange lijst met alle afwezigheden, of ze nu aangevraagd, goedgekeurd, afgewezen of al voorbij zijn. Voor de planner staan de knoppen goedkeuren en afwijzen tussen de rest, en er is geen zoek- of filtermogelijkheid.

## Voorstel: een eigen pagina in plaats van het venster
Het gebruikersmenu opent voortaan de pagina Afwezigheid. Een nieuwe afwezigheid ingeven gebeurt met een knop "+ Afwezigheid", die een klein en compact venster opent met alleen het formulier. Het overzicht krijgt zo de hele pagina.

## 3 layout-opties

### Optie A: Tabbladen (eenvoudigste)
```text
[ Te beoordelen (2) ] [ Komend ] [ Voorbij ]      [+ Afwezigheid]
--------------------------------------------------------------
 Jan     ma 10 – vr 14 nov   Verlof          [Goedkeuren][Afwijzen]
 Sofie   wo 12 nov  VM       Dokter
```
- Compacte rijen (1 regel per afwezigheid) in plaats van grote kaarten.
- Medewerkers zien "Mijn afwezigheden" met dezelfde tabbladen, zonder het tabblad Te beoordelen.

### Optie B: Teamkalender (tijdlijn), beste overzicht voor de planner
```text
            ma di wo do vr za zo | ma di ...
 Jan        ██ ██ ██ ██ ██       |
 Sofie            ▓▓             |      ░░ (aangevraagd)
 Pieter                          | ██ ██
 < november 2026 >     [Week | Maand]     [+ Afwezigheid]
```
- Per medewerker een rij, gekleurde balken per afwezigheid (vol = goedgekeurd, gestreept = aangevraagd).
- Tik op een balk om details te zien of om goed te keuren of af te wijzen. Tik op een lege cel om meteen een afwezigheid voor die persoon en dag in te geven.
- Daaronder een korte lijst "Te beoordelen".
- Op een gsm (375px) wordt dit een kleinere weekweergave die je horizontaal kan scrollen.

### Optie C: Dashboard met kaartjes + lijst per maand
```text
[ 2 te beoordelen ] [ 3 vandaag afwezig ] [ 5 deze maand ]
Te beoordelen   ......  (alleen zichtbaar als er iets is)
November 2026
  Jan    10–14 nov  Verlof      Goedgekeurd
  Sofie  12 nov VM  Dokter      Aangevraagd
December 2026 ...
```
- Bovenaan tikbare kaartjes die ook als filter werken.
- Lijst gegroepeerd per maand, voorbije afwezigheden standaard ingeklapt.

## Verbeteringen (bij elke optie)
1. Een eigen pagina, met het formulier in een apart compact venster.
2. Snelle keuzes in het formulier: Vandaag, Morgen, Deze week, en daarnaast Hele dag / Voormiddag / Namiddag als knoppen (deze waarden kent de database al, maar ze zijn nu verborgen).
3. Reden als keuzeknoppen (Verlof, Ziek, Dokter, Opleiding, Andere…), met een eigen kleur per soort.
4. Duur zichtbaar maken, bijvoorbeeld "5 dagen" of "½ dag".
5. Alles wat voorbij is standaard verbergen of inklappen.
6. Planner: filter op medewerker en een teller "te beoordelen" bij het menu-item.
7. Bij goedkeuren meteen tonen of er taken in die periode vallen (die controle bestaat al aan de serverkant), met een link naar die taken.
8. Een afwezigheid bewerken in plaats van ze te verwijderen en opnieuw in te geven.
9. Medewerkers zien bij hun eigen aanvraag duidelijk de status en wie die goedkeurde.
10. Een melding "Vandaag afwezig: Jan, Sofie" bovenaan de planning (optioneel).

## Technische details
- `pages/afwezigheid.php` wordt een volwaardige pagina, `assets/afwezigheid.js` wordt opgesplitst in overzicht en formulier-venster, en `[data-abs-open]` in het menu verwijst naar `index.php?page=afwezigheid`.
- Bewerken: nieuwe `absence-update` case in `api.php` met dezelfde controles op overlap en conflicten met taken als `absence-save`.
- De soort reden blijft het vrije tekstveld `reason` (geen schemawijziging), met vaste suggesties. Optioneel komt er een `kind`-kolom bij via de app_migrations-ledger.
- `absences`-API: parameters `scope` (komend/voorbij) en `user` toevoegen.
- Versie 1.8.124, met een nieuwe zip.

## Keuze van de weergave door de beheerder
- Alle drie de weergaven (A Tabbladen, B Teamkalender, C Dashboard) worden gebouwd.
- In Instellingen > Afwezigheid kiest de beheerder de standaardweergave, apart voor planners en voor medewerkers (bijvoorbeeld Teamkalender voor planners en Tabbladen voor medewerkers).
- Bovenaan de pagina staat een kleine schakelaar [Lijst | Kalender | Dashboard], zodat iemand zelf even kan wisselen. De beheerder kan die schakelaar uitzetten.
- Alle verbeteringen 1 tot en met 10 worden uitgevoerd.
- Opslag: `app_settings.absence_view_planner`, `absence_view_staff` en `absence_view_switch`, toegevoegd via de app_migrations-ledger en opgeslagen via de bestaande settings-case in `api.php`.
