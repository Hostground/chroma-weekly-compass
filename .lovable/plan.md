# Plan: overzichtelijkere verlof-overzichtmail (v1.10.35)

## Wat verandert er in de mail
Nu staat elke afwezigheid als één lange zin ("Vincent: 16-12-2026 · Hele dag · Vergadering…") die over meerdere regels loopt. Dat wordt per afwezigheid een nette rij onder de weekkop:

```text
┃ Week 52 (21-12 – 27-12)
┌────────────────────────────────────┐
│ Daniel                    11 dagen │
│ do 24-12 t/m zo 03-01 · Hele dag   │
│ Werken bij mij thuis               │
├────────────────────────────────────┤
│ Vincent                    3 dagen │
│ do 24-12 t/m za 26-12 · Hele dag   │
│ Verlof – Kerstmis.                 │
└────────────────────────────────────┘
```

- Naam vetgedrukt bovenaan, aantal dagen rechts.
- Datum korter met weekdag (jaartal alleen als het afwijkt van dit jaar), plus dagdeel.
- Reden op een eigen regel in grijs; weggelaten als er geen reden is.
- Weken blijven als groene kop, met tussen de rijen een dunne scheidingslijn.
- Afwezigheden die over meerdere weken lopen staan alleen bij de week waarin ze beginnen (zoals nu).
- Bovenaan een korte samenvatting: "4 afwezigheden · 2 collega's".
- Het onderwerp wordt "Afwezigheden 14-12 – 13-01 (4)" in plaats van met volledig jaartal.
- De platte-tekstversie (voor mailprogramma's zonder opmaak) wordt ook netter ingesprongen.

Hetzelfde rij-ontwerp gebruiken we in de gebundelde melding "X gaf afwezigheid in", zodat beide mails er hetzelfde uitzien. De testknop in Instellingen toont meteen de nieuwe opmaak.

## Technische details
- `includes/absence-mail.php`: nieuwe pure `absence_mail_row(array $a, DateTimeImmutable $today): array` (naam, periode, dagdeel, reden, dagen) en `absence_weekly_text()` schrijft rijen met een eigen regelprefix (`▸ naam|dagen|periode|reden`) zodat de tekst-naar-HTML stap ze herkent.
- `includes/deliveries.php` `delivery_html_body()`: nieuwe herkenning voor `▸`-regels → tabelrij (inline styles, mailclient-veilig, ook Thunderbird/Gmail mobiel); platte tekst toont ze als ingesprongen blok.
- Periode in onderwerp: `{{periode}}` korter formatteren; bestaande sjablonen blijven werken.
- `tests/absence-mail.test.php`: tests voor rijopbouw (dagen, jaartal alleen bij ander jaar, lege reden weggelaten) en groepering per week.
- Versie 1.10.35, ZIP in Bestanden.
