## Avant: één overzichtelijke tabel met standen (versie 1.8.114)

### Wat verandert
- **Eén tabel:** de tabbladen "Sessies" en "Onderhoud & correcties" verdwijnen. Sessies, onderhoud en correcties staan samen in één lijst, per dag gegroepeerd en op volgorde van stand.
- **Geen kloktijden meer:** de kolom "09:52 – 09:57" verdwijnt. Elke sessierij toont: medewerker, standen ("1.664,6 → 1.664,7 u") en de uren op basis van die standen.
- **Onderhoud als label:** op de plek waar het onderhoud gebeurde staat een rij met een groen label **Onderhoud** (of grijs **Correctie**) en de stand. Tik of zweef over het label voor een tooltip met: wie, stand, klepelmaaier of avant, notitie en eventueel de foto-link.
- Totalen (Vandaag / Deze week / Deze maand en per dag) blijven op de standen gebaseerd; onderhoud telt niet mee in de uren.
- Filters (Iedereen, klepelmaaier, korte sessies, meer tonen) blijven en gelden voor de sessies; onderhoudsrijen blijven altijd zichtbaar binnen de getoonde dagen.

### Wat blijft zoals het is
- **Start / Stop Avant** met de lopende klok meet nog de gewerkte tijd en stelt bij stoppen de nieuwe stand voor.
- "· 5 min getikt" achter de standen blijft als info.
- **Stand invoeren** (handmatig) en de onderhoudsknoppen bovenaan werken zoals nu.
- Verwijderknop (beheerder) blijft op elke rij.

### Technisch
- `assets/avant.js` renderLog: sessies en logs samenvoegen tot één gesorteerde lijst (op datum, aflopend), tab-schakelaar weghalen, `avant-srow-time` weglaten, logrij als compacte rij met badge + tooltip (`title` + tik-popover voor mobiel).
- `assets/app.css`: rijlayout zonder tijdkolom, stijl voor onderhoudsrij en tooltip.
- `version.php` naar 1.8.114, tests draaien, `werkplanning-v1.8.114.zip` opleveren.
