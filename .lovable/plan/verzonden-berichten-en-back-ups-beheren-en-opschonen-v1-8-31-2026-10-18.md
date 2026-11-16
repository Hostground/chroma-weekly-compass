# Verzonden berichten en back-ups beheren en opschonen (v1.8.31)

## Verzonden berichten (Instellingen, tab E-mails)
- De lijst toont 25 berichten per pagina, met "Vorige / Volgende" en het totaal ("1–25 van 1.240").
- Er komt een zoekveld voor ontvanger of onderwerp, naast de bestaande filters (Mislukt, Geopend, E-mail, Push…).
- Een vakje per regel en "alles selecteren", met een knop **Geselecteerde verwijderen**.
- Een knop **Opschonen…** opent een venster met keuzes:
  - berichten ouder dan 30, 90 of 180 dagen, of 1 jaar;
  - alleen geslaagde, alleen mislukte of alles.
  Vóór het verwijderen zie je hoeveel berichten weggaan.
- Een instelling **Automatisch opschonen na X dagen** (standaard 180, 0 = nooit) draait mee met de dagelijkse taak.
- Mislukte berichten die nog opnieuw verstuurd kunnen worden, blijven bewaard tot ze echt opgegeven zijn.

## Back-ups
- De twee lijsten (tab Back-up en tab Bijwerken) krijgen dezelfde beheerweergave:
  - soortfilter (Automatisch, Handmatig, Voor herstel, Voor update, Geüpload);
  - per pagina 15 back-ups;
  - bovenaan het totaal aantal en de totale grootte.
- In de lijst bij Bijwerken kun je ook downloaden en verwijderen.
- Een vakje per regel, met **Geselecteerde verwijderen**.
- **Opschonen…** gebeurt per soort: "bewaar de nieuwste N" en/of "verwijder ouder dan X dagen". Je ziet vooraf hoeveel back-ups en hoeveel MB er vrijkomen.
- De nieuwste back-up wordt nooit verwijderd.
- Een instelling **Bewaartermijn back-ups** in dagen (nu vast 30) en een **maximum aantal**. De dagelijkse opschoning gebruikt die.

## Technisch
- `includes/deliveries.php`: `delivery_list($filter, $q, $page, $per)` geeft items + total terug. Nieuw: `delivery_delete(ids)`, `delivery_purge(days, status, dryRun)` (slaat `failed` met `attempts < MAX` over) en `delivery_auto_purge()` vanuit `cron.php`.
- `includes/backup.php`: `backup_list()` omvat ook de pre-update-zips (type "Voor update"). Nieuw: `backup_delete_many(names)` en `backup_purge(type, keep, days, dryRun)`. De retentie komt uit settings (`backup_retention_days`, `backup_max_count`) met de huidige 30 dagen als terugval. De nieuwste back-up wordt altijd overgeslagen.
- `api.php`: `admin-deliveries` krijgt `q/page/per`. Nieuw: `admin-delivery-delete`, `admin-delivery-purge` en `backup-delete-many`/`backup-purge` (met `dry_run`), allemaal admin-only en POST.
- `pages/instellingen.php` + `assets/instellingen.js`: paginering, selectie, opschoonvensters en de instellingvelden. De lijst bij Bijwerken gebruikt dezelfde render als de tab Back-up.
- Controle: `php -l`, `node --check`, de bestaande tests en een browsercontrole op een testpagina. `version.php` → 1.8.31, `werkplanning-v1.8.31.zip` in Files, `roadmap.md` bijwerken.
