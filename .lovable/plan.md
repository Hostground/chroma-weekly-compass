# Avant-urenteller duidelijker (v1.10.30)

## Wat verandert
Onder de grote urenteller staat nu "Met klepelmaaier" of "Alleen Avant". Dat beschrijft alleen de schakelaar en zegt niets over uren. Dit vervangen we door:

```text
            URENTELLER
            1.670 u  ✎
 Deze week 1 min · deze maand 3 u 30 min
 waarvan 0 min · 2 u 10 min met klepelmaaier
```

- De tweede regel toont per week en per maand hoeveel van die uren met de klepelmaaier gewerkt is.
- Tijdens een lopende sessie met klepelmaaier telt de regel live mee, net als de bovenste regel.
- Is er nog geen klepelmaaier-gebruik, dan staat er "waarvan 0 min met klepelmaaier", zodat het altijd duidelijk is.
- Of de klepelmaaier aan staat, blijft zichtbaar via de foto en de Maaier-schakelaar onderaan. De tekst "Alleen Avant" / "Met klepelmaaier" verdwijnt.

## Technisch
- `includes/machines.php`: extra `week_mower_hours` en `month_mower_hours` (zelfde SUM-query met `attachment_id IS NOT NULL`).
- `assets/avant.js`: `#avx-mower-note` vult "waarvan X · Y met klepelmaaier"; bij lopende sessie met onderdeel wordt de lopende tijd erbij opgeteld. Opmaak als muted tekst onder de weekregel.
- Kleine pure helper voor de tekst + test in `tests/`.
- Versie naar 1.10.30, zip in Bestanden.
