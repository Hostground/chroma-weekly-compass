<?php
declare(strict_types=1);
require_once __DIR__ . '/../includes/layout.php';

/* 1.8.124: volwaardige afwezigheidspagina met drie weergaves (instelbaar door de beheerder). */
require_login(false);
ensure_absence_table();
$set = app_settings();
$needsApproval = absence_requires_approval();
$view = is_planner() ? ($set['absence_view_planner'] ?? 'calendar') : ($set['absence_view_staff'] ?? 'tabs');
$actions = '<button class="btn" type="button" id="abs-new">' . icon('plus') . '<span>Afwezigheid</span></button>';

layout_header('Afwezigheid', 'afwezigheid', $actions, 'Afwezigheid');
?>
<div id="abs-page" class="abs-page"
     data-view="<?= e($view) ?>"
     data-switch="<?= !empty($set['absence_view_switch']) ? '1' : '0' ?>"
     data-approval="<?= $needsApproval ? '1' : '0' ?>">
  <div class="abs-toolbar">
    <p class="muted abs-intro"><?= is_planner() ? 'Overzicht van het team.' : 'Jouw afwezigheden.' ?><?= $needsApproval && !is_planner() ? ' Een planner keurt je aanvraag goed.' : '' ?></p>
    <div class="abs-tools">
      <?php if (is_planner()): ?><select id="abs-filter-user" class="abs-filter" aria-label="Medewerker"><option value="">Iedereen</option></select><?php endif; ?>
      <div class="abs-seg abs-switch" id="abs-switch" role="tablist" aria-label="Weergave" hidden>
        <button type="button" data-view="tabs">Lijst</button>
        <button type="button" data-view="calendar">Kalender</button>
        <button type="button" data-view="dashboard">Dashboard</button>
      </div>
    </div>
  </div>
  <div id="abs-view"><p class="muted">Laden…</p></div>
</div>
<?php layout_footer(); ?>
