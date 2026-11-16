<?php
declare(strict_types=1);
require_once __DIR__ . '/../includes/layout.php';

require_planner(false);
ensure_recurring_tables();

$actions = '<button class="btn btn-sm" id="rec-add">' . icon('plus') . 'Nieuwe regel</button>'
    . '<span class="rec-menu-wrap"><button class="btn btn-outline btn-sm rec-more" id="rec-more" type="button" aria-label="Meer acties" aria-haspopup="true">⋯</button>'
    . '<div class="rec-menu hidden" id="rec-page-menu" role="menu">'
    . '<button id="rec-generate" role="menuitem" title="Zet ontbrekende taken nu in de planning. Er wordt niets dubbel aangemaakt.">' . icon('calendar-days') . 'Nu inplannen</button>'
    . '<button id="rec-reset" role="menuitem" title="Wist toekomstige open herhaalde taken en plant ze opnieuw volgens de huidige regels. Voltooide taken blijven.">' . icon('refresh-cw') . 'Planning resetten</button>'
    . '</div></span>';

layout_header('Terugkerende taken', 'terugkerend', $actions, 'Terugkerende taken');
?>
<details class="rec-info">
  <summary class="muted">Actieve regels worden automatisch <?= RECURRING_HORIZON_DAYS ?> dagen vooruit ingepland. <span class="rec-info-more">Meer info</span></summary>
  <p class="muted">Aanpassingen gelden enkel voor taken die nog moeten aangemaakt worden. Concepten hebben nog geen vaste planning en maken nog geen taken aan.</p>
</details>

<div class="tabs" role="tablist">
  <button class="tab is-active" data-filter="all" role="tab">Alles <span class="tab-count" data-count="all"></span></button>
  <button class="tab" data-filter="active" role="tab">Actief <span class="tab-count" data-count="active"></span></button>
  <button class="tab" data-filter="draft" role="tab">Concept <span class="tab-count" data-count="draft"></span></button>
  <button class="tab" data-filter="paused" role="tab">Gepauzeerd <span class="tab-count" data-count="paused"></span></button>
</div>

<div class="rec-search-wrap">
  <input type="search" id="rec-search" placeholder="Zoek een taak…">
</div>

<div class="card rec-card"><div class="table-wrap rec-table-wrap">
  <table class="rec-table">
    <thead><tr><th>Taak</th><th>Planning</th><th>Medewerker</th><th class="rec-end">Status</th></tr></thead>
    <tbody id="rec-body"><tr><td colspan="4" class="muted">Laden…</td></tr></tbody>
  </table>
</div></div>

<div id="rec-empty" class="hidden" style="margin-top:1rem">
  <p class="empty">Er zijn nog geen terugkerende taken.</p>
  <button class="btn btn-outline btn-sm" id="rec-seed">Startlijst domein en paarden laden</button>
</div>
<?php layout_footer(['terugkerend.js']); ?>
