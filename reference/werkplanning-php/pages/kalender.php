<?php
declare(strict_types=1);
require_once __DIR__ . '/../includes/layout.php';

require_login(false);
$actions = is_planner() ? '<button class="btn" id="new-task">' . icon('plus') . 'Nieuwe taak</button>' : '';

layout_header('Kalender', 'kalender', $actions, 'Kalender');
?>
<div class="cal-head cal-toolbar">
<div class="tabs cal-tabs" role="tablist">
  <button class="tab is-active" data-view="month" role="tab">Maand</button>
  <button class="tab" data-view="list" role="tab">Lijst</button>
</div>
  <button class="btn btn-outline btn-icon" id="prev" aria-label="Vorige"><?= icon('chevron-left') ?></button>
  <button class="btn btn-outline btn-icon" id="next" aria-label="Volgende"><?= icon('chevron-right') ?></button>
  <button class="btn btn-outline btn-sm" id="today">Vandaag</button>
  <span class="cal-title" id="range"></span>
  <span class="cal-toolbar-right">
  <button type="button" class="btn btn-outline btn-sm cal-filter-toggle" id="cal-filter-toggle" aria-expanded="false" aria-controls="cal-filter-panel"><?= icon('search') ?>Filters <span id="cal-filter-count"></span></button>
  <span class="cal-style-wrap">
    <button type="button" class="btn btn-outline btn-sm" id="cal-style-btn" aria-haspopup="true" aria-expanded="false">Weergave</button>
    <div class="cal-style-pop card" id="cal-style-pop" hidden>
      <p class="cal-style-head">Kies je weergave</p>
      <div class="cal-style-grid">
        <button type="button" data-style="panel"><span class="cs-prev cs-panel"><i></i><b></b></span><strong>Stipjes + daglijst</strong><small>Maand met stipjes, taken van de dag eronder</small></button>
        <button type="button" data-style="quiet"><span class="cs-prev cs-quiet"><i></i><i></i><i></i><i></i></span><strong>Taakbalkjes</strong><small>Maand met korte taaktitels per dag</small></button>
      </div>
    </div>
  </span>
  <button type="button" class="btn btn-outline btn-icon cal-wide-btn" id="cal-wide" aria-label="Volledige breedte" title="Volledige breedte"><?= icon('maximize', 'icon ic-max') . icon('minimize', 'icon ic-min') ?></button>
  </span>
</div>
<?php if (is_planner()): ?>
<div id="cal-people" class="cal-people" aria-label="Filter op medewerker"></div>
<?php endif; ?>
<section class="cal-filter-section" aria-label="Kalenderfilters">
<div id="cal-filter-panel" class="cal-filter-panel">
<div class="cal-filter">
  <label for="cal-q" class="sr-only">Zoeken</label>
  <input type="search" id="cal-q" placeholder="Zoek titel, omschrijving of adres">
  <?php if (is_planner()): ?>
  <label for="cal-person" class="sr-only">Medewerker</label>
  <select id="cal-person"><option value="">Alle medewerkers</option><option value="none">Niet toegewezen</option></select>
  <?php endif; ?>
  <label for="cal-status" class="sr-only">Status</label>
  <select id="cal-status">
    <option value="">Alle statussen</option>
    <option value="unconfirmed">Nog te bevestigen</option>
    <option value="confirmed">Bevestigd</option>
    <option value="planned">Gepland</option>
    <option value="in_progress">In uitvoering</option>
    <option value="done">Voltooid</option>
  </select>
  <label for="cal-type" class="sr-only">Type</label>
  <select id="cal-type">
    <option value="">Alle types</option>
    <option value="single">Alleen eenmalig</option>
    <option value="recurring">Alleen herhalend</option>
    <option value="report">Alleen meldingen</option>
  </select>
  <label for="cal-category" class="sr-only">Categorie</label>
  <select id="cal-category"><option value="">Alle categorieën</option></select>
  <button type="button" class="btn btn-outline btn-sm" id="cal-reset" hidden>Filters wissen</button>
</div>
<div id="cal-colorbox" class="cal-colorbox"></div>
</div>
</section>
<?php if (is_planner()): ?>
<div id="cal-legend" class="cal-legend" hidden></div>
<?php endif; ?>
<script>window.CAL_PREFS = <?= json_encode(user_cal_prefs((string) user_id())) ?>; window.CAL_COLORS = <?= json_encode(user_cal_colors() ?: new stdClass()) ?>;</script>
<div id="calendar"><div class="skeleton"></div></div>
<?php layout_footer(['kalender.js']); ?>
