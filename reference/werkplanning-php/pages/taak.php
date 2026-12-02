<?php
declare(strict_types=1);
require_once __DIR__ . '/../includes/layout.php';

$user = require_login(false);
ensure_recurring_tables();
$task = db_one('SELECT * FROM tasks WHERE id = ?', [(string) ($_GET['id'] ?? '')]);
if (!$task || !can_access_task($task)) {
    http_response_code(404);
    layout_header('Taak', '', '', 'Taak niet gevonden');
    echo '<p class="empty">Deze taak bestaat niet of je hebt er geen toegang toe. <a href="/?page=planning">Terug naar de planning</a>.</p>';
    layout_footer();
    exit;
}

$assignees = [];
$confirmations = task_assignee_confirmations($task);
foreach (task_assignee_ids($task) as $aid) {
    if ($row = db_one('SELECT full_name, email, phone FROM users WHERE id = ?', [$aid])) {
        $row['confirmed'] = $confirmations[$aid] ?? false;
        $assignees[] = $row;
    }
}
$isAssignee = array_key_exists((string) $user['id'], $confirmations);
$canConfirm = !$task['confirmed_at'] && ($isAssignee ? !$confirmations[(string) $user['id']] : is_planner());
$confirmedBy = $task['confirmed_by'] ? db_one('SELECT full_name FROM users WHERE id = ?', [$task['confirmed_by']]) : null;
$creator = !empty($task['created_by']) ? db_one('SELECT full_name FROM users WHERE id = ?', [$task['created_by']]) : null;
$creatorName = $creator ? trim((string) ($creator['full_name'] ?? '')) : '';

$actions = '<a class="btn btn-ghost btn-icon" href="/?page=planning" aria-label="Terug">' . icon('arrow-left') . '</a>';
if (is_planner()) {
    $actions .= '<button class="btn btn-outline btn-sm" id="send-reminder">' . icon('bell') . 'Herinnering</button>';
    $actions .= '<button class="btn btn-sm" id="edit-task">Bewerken</button>';
}

$recurring = db_one('SELECT r.id, r.title FROM recurring_task_occurrences o JOIN recurring_tasks r ON r.id = o.recurring_task_id WHERE o.task_id = ?', [$task['id']]);

layout_header($task['title'], '', $actions, $task['title']);
require_once __DIR__ . '/../includes/digest.php';
require_once __DIR__ . '/../includes/share.php';
?>
<script>window.WP_SHARE = <?= json_encode(['title' => 'Taak: ' . $task['title'], 'url' => '/?page=taak&id=' . rawurlencode((string) $task['id']) . '&s=' . share_sig((string) $task['id'])], JSON_HEX_TAG | JSON_UNESCAPED_UNICODE) ?>;</script>
<div class="grid-2">
  <div class="stack">
    <div class="card"><div class="card-body">
      <div class="row">
        <span class="badge badge-<?= e($task['status']) ?>"><?= e(STATUS_LABEL[$task['status']]) ?></span>
        <?php if (!empty($task['category'])): ?><span class="cat-tag has-cat" style="pointer-events:none">🏷️ <?= e($task['category']) ?></span><?php endif; ?>
        <?php if ($recurring): ?>
          <span class="rec-badge" title="Terugkerende taak">↻ Herhalend</span>
          <?php if (is_planner()): ?><a class="rec-edit" href="/?page=terugkerend&amp;edit=<?= e((string) $recurring['id']) ?>">✎ herhaling aanpassen</a><?php endif; ?>
        <?php endif; ?>
        <?php if ($task['confirmed_at']): ?>
          <?php if ((int) ($task['requires_confirmation'] ?? 1) === 0 || ($recurring && (int) ($recurring['requires_confirmation'] ?? 1) === 0 && !$confirmedBy)): ?>
            <span class="badge badge-soft" title="Geen bevestiging gevraagd"><?= icon('check-circle') ?>Auto bevestigd</span>
          <?php else: ?>
            <span class="badge badge-soft"><?= icon('check-circle') ?>Bevestigd<?= $confirmedBy ? ' door ' . e($confirmedBy['full_name']) : '' ?></span>
          <?php endif; ?>
        <?php elseif ($task['status'] !== 'done'): ?>
          <?php $confOk = count(array_filter($confirmations)); $confN = count($confirmations); ?>
          <?php if ($confN > 1 && $confOk > 0): ?>
            <span class="badge badge-partial-conf" title="<?= $confOk ?> van <?= $confN ?> medewerkers heeft bevestigd"><?= icon('check-circle') ?><?= $confOk ?>/<?= $confN ?> bevestigd</span>
          <?php else: ?>
            <span class="badge badge-unconfirmed">Te bevestigen</span>
          <?php endif; ?>
        <?php endif; ?>
        <?php if ($creatorName !== ''): ?>
          <span class="task-creator">Ingepland door <?= e($creatorName) ?></span>
        <?php endif; ?>
      </div>
      <p class="muted" style="margin-top:.5rem"><?= icon('clock') ?> <?= e(nl_date($task['starts_at'])) ?><?= task_is_all_day($task) ? '' : ' · ' . e(nl_time($task['starts_at'])) . ' – ' . e(nl_time($task['ends_at'])) ?></p>
      <?php if ($task['address']): ?>
        <p class="muted"><?= icon('map-pin') ?> <?= e($task['address']) ?></p>
      <?php endif; ?>
      <?php if ($task['description'] !== ''): ?>
        <p style="margin-top:.75rem;white-space:pre-wrap"><?= e($task['description']) ?></p>
      <?php endif; ?>
      <div class="row" style="margin-top:1rem">
        <?php if (is_planner()): ?>
          <label for="status" style="margin:0">Status</label>
          <select id="status" style="width:auto">
            <?php foreach (STATUS_LABEL as $key => $label): ?>
              <option value="<?= e($key) ?>" <?= $task['status'] === $key ? 'selected' : '' ?>><?= e($label) ?></option>
            <?php endforeach; ?>
          </select>
        <?php elseif ($task['status'] === 'done'): ?>
          <span class="done-mark">✓ Afgerond</span>
          <button class="btn btn-ghost btn-sm" id="mark-open">Heropenen</button>
        <?php elseif ($isAssignee && empty($confirmations[(string) $user['id']]) && !$task['confirmed_at']): ?>
          <button class="btn" id="confirm-task"><?= icon('check-circle') ?>Taak bevestigen</button>
        <?php else: ?>
          <button class="btn" id="mark-done">✓ Markeren als afgerond</button>
        <?php endif; ?>
        <?php if ($canConfirm && is_planner()): ?>
          <button class="btn btn-outline btn-sm" id="confirm-task"><?= icon('check-circle') ?>Bevestigen</button>
        <?php endif; ?>
      </div>
    </div></div>

    <div class="card"><div class="card-body">
      <h2 class="section-title"><?= count($assignees) > 1 ? 'Medewerkers' : 'Medewerker' ?></h2>
      <?php if ($assignees): foreach ($assignees as $assignee): ?>
        <div style="margin-bottom:.5rem">
        <p><span class="conf-dot <?= $assignee['confirmed'] ? 'is-ok' : 'is-no' ?>" title="<?= $assignee['confirmed'] ? 'Bevestigd' : 'Nog niet bevestigd' ?>" aria-label="<?= $assignee['confirmed'] ? 'Bevestigd' : 'Nog niet bevestigd' ?>"></span><strong><?= e($assignee['full_name']) ?></strong></p>
        <?php if ($assignee['email']): ?><p class="muted"><a href="mailto:<?= e($assignee['email']) ?>"><?= e($assignee['email']) ?></a></p><?php endif; ?>
        <?php if ($assignee['phone']): ?><p class="muted"><a href="tel:<?= e($assignee['phone']) ?>"><?= e($assignee['phone']) ?></a></p><?php endif; ?>
        </div>
      <?php endforeach; ?>
        <?php if (count($assignees) > 1): ?><p class="muted">Elke medewerker moet de taak bevestigen.</p><?php endif; ?>
      <?php else: ?>
        <p class="muted">Nog niemand toegewezen.</p>
      <?php endif; ?>
      <p class="muted" id="reminder-info" style="margin-top:.5rem"></p>
    </div></div>

    <div class="card"><div class="card-body">
      <h2 class="section-title">Foto's</h2>
      <div class="row photo-actions" style="margin-bottom:.75rem">
        <label class="btn btn-outline btn-sm" for="photo-camera"><?= icon('camera') ?>Foto maken</label>
        <input id="photo-camera" type="file" accept="image/*" capture="environment" class="hidden" data-photo-input>
        <label class="btn btn-outline btn-sm" for="photo-gallery"><?= icon('image-plus') ?>Uit galerij</label>
        <input id="photo-gallery" type="file" accept="image/*" multiple class="hidden" data-photo-input>
      </div>
      <p id="photo-status" class="photo-status" role="status" aria-live="polite" hidden></p>
      <div id="photos" class="photos"></div>
    </div></div>

    <div class="card"><div class="card-body">
      <h2 class="section-title">Vragen &amp; berichten</h2>
      <div id="task-chat-list" class="tchat-list" aria-live="polite"><p class="muted">Laden…</p></div>
      <form id="task-chat-form" class="tchat-form" onsubmit="return false;">
        <textarea id="task-chat-input" class="tchat-input" rows="2" maxlength="2000" placeholder="Stel een vraag of plaats een bericht…"></textarea>
        <button type="submit" class="btn btn-sm tchat-send">Verstuur</button>
      </form>
    </div></div>
  </div>

  <div class="stack taak-map-col">
    <?php if ($task['latitude'] !== null && $task['longitude'] !== null): ?>
      <div id="map" class="map"></div>
      <ol id="map-points" class="map-points" hidden></ol>
      <a class="btn btn-outline btn-sm" target="_blank" rel="noopener"
         href="https://www.google.com/maps/dir/?api=1&destination=<?= e((string) $task['latitude']) ?>,<?= e((string) $task['longitude']) ?>"><?= icon('map-pin') ?>Route openen</a>
    <?php else: ?>
      <p class="empty">Er is geen locatie aan deze taak gekoppeld.</p>
    <?php endif; ?>
  </div>
</div>
<script>window.TASK = <?= json_encode([
    'id' => $task['id'],
    'title' => $task['title'],
    'description' => $task['description'],
    'starts_at' => utc_to_iso($task['starts_at']),
    'ends_at' => utc_to_iso($task['ends_at']),
    'all_day' => task_is_all_day($task),
    'status' => $task['status'],
    'address' => $task['address'],
    'latitude' => $task['latitude'] !== null ? (float) $task['latitude'] : null,
    'longitude' => $task['longitude'] !== null ? (float) $task['longitude'] : null,
    'map_points' => map_points_out($task['map_points'] ?? null),
    'assignee_id' => $task['assignee_id'],
    'assignee_ids' => task_assignee_ids($task),
    'category' => $task['category'] ?? null,
], JSON_UNESCAPED_SLASHES) ?>;</script>
<?php layout_footer(['taak.js', 'task-chat.js']); ?>
