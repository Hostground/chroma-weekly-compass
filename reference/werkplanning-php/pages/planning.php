<?php
declare(strict_types=1);
require_once __DIR__ . '/../includes/layout.php';

$user = require_login(false);
$actions = '';
if (is_planner()) {
    $actions .= '<button class="btn btn-outline btn-icon" id="export-open" data-planner="1" aria-label="Exporteren" title="Exporteren">' . icon('download') . '</button>';
    $actions .= '<button class="btn" id="new-task">' . icon('plus') . '<span class="new-task-label">Nieuwe taak</span></button>';
}
$status = '<button class="btn btn-outline btn-sm pending-btn" id="pending-open" type="button" aria-label="Te bevestigen" title="Te bevestigen">' . icon('check-circle') . '<span class="pb-long">Te bevestigen</span><span class="pb-short">Bevestigen</span><span class="pending-count" id="pending-count" hidden>0</span></button>';
if (is_planner()) {
    $status .= '<button class="btn btn-outline btn-sm overdue-btn" id="overdue-open" type="button" aria-label="Niet afgehandeld" title="Niet afgehandeld">' . icon('clock') . '<span class="pb-long">Niet afgehandeld</span><span class="pb-short">Achterstand</span><span class="overdue-count" id="overdue-count" hidden>0</span></button>';
}

layout_header('Planning', 'planning', $actions, 'Planning');
?>
<div class="status-strip"><?= $status ?></div>
<div class="abs-today" id="abs-today" hidden></div>
<div class="cal-head">
  <button class="btn btn-outline btn-icon" id="prev" aria-label="Vorige week"><?= icon('chevron-left') ?></button>
  <button class="btn btn-outline btn-icon" id="next" aria-label="Volgende week"><?= icon('chevron-right') ?></button>
  <button class="btn btn-outline btn-sm" id="today">Vandaag</button>
  <span class="cal-title" id="range"></span>
</div>
<section class="card todo-card" id="todo-card" data-mobile-style="<?= e(app_settings()['todo_mobile_style'] ?? 'tworow') ?>">
  <div class="card-body">
    <div class="row"><strong id="todo-heading">Losse taken</strong><span class="badge badge-soft" id="todo-count" hidden></span><?php if (is_planner()): ?><button type="button" class="btn btn-outline btn-sm todo-add-toggle" id="todo-add-toggle" aria-expanded="false"><?= icon('plus') ?>Taak</button><?php endif; ?></div>
    <?php if (is_planner()): ?>
    <div class="todo-add" hidden>
      <div class="field-row">
        <input type="text" id="todo-title" lang="nl" spellcheck="true" autocorrect="on" placeholder="Korte taak typen en op Enter drukken…">
        <button class="btn btn-icon" id="todo-save" aria-label="Taak toevoegen"><?= icon('plus') ?></button>
      </div>
      <div class="field-row todo-options-row">
        <select id="todo-assignee"><option value="">Hele team</option></select>
        <button class="btn btn-outline btn-sm" id="todo-bulk-toggle" type="button">Lijst plakken</button>
      </div>
      <div id="todo-bulk" hidden>
        <textarea id="todo-bulk-text" rows="5" lang="nl" spellcheck="true" placeholder="Eén taak per regel"></textarea>
        <button class="btn btn-sm" id="todo-bulk-save" type="button">Alles toevoegen</button>
      </div>
    </div>
    <?php endif; ?>
    <div id="todo-list"><p class="muted">Laden…</p></div>
  </div>
</section>
<div id="list" class="stack"><div class="skeleton"></div></div>
<?php layout_footer(['planning.js', 'export.js']); ?>
