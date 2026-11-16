<?php
declare(strict_types=1);
require_once __DIR__ . '/../includes/layout.php';

require_admin(false);
ensure_activity_table();

layout_header('Activiteit', 'instellingen', '<a class="btn btn-ghost btn-icon" href="/?page=instellingen" aria-label="Terug">' . icon('arrow-left') . '</a>', 'Activiteitenlog');
?>
<div class="act-page">
  <div class="card"><div class="card-body act-filters">
    <input type="search" id="act-q" placeholder="Zoeken in acties…">
    <select id="act-user"><option value="">Alle gebruikers</option></select>
    <select id="act-cat"><option value="">Alle soorten</option></select>
    <label class="act-date">Van <input type="date" id="act-from"></label>
    <label class="act-date">Tot <input type="date" id="act-to"></label>
  </div></div>
  <p class="muted act-count" id="act-count"></p>
  <div id="act-list" class="act-list"><p class="muted">Laden…</p></div>
  <div class="row act-pager" id="act-pager"></div>
  <div class="card act-retention"><div class="card-body row" style="gap:.5rem;flex-wrap:wrap">
    <label for="act-days">Logregels bewaren</label>
    <input type="number" id="act-days" min="0" max="3650" style="width:6rem"> <span class="muted">dagen (0 = altijd)</span>
    <button type="button" class="btn btn-sm btn-outline" id="act-days-save">Opslaan</button>
  </div></div>
</div>
<?php
layout_footer(['activiteit.js']);
