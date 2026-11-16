<?php
declare(strict_types=1);
require_once __DIR__ . '/../includes/layout.php';
require_once __DIR__ . '/../includes/devices.php';

require_planner(false);

$members = db_all(
    'SELECT u.id, u.full_name, u.email, u.phone,
            (SELECT COUNT(*) FROM tasks t WHERE t.assignee_id = u.id) AS total,
            (SELECT COUNT(*) FROM tasks t WHERE t.assignee_id = u.id AND t.status <> \'done\') AS open_count
     FROM users u
     WHERE u.deactivated_at IS NULL
     ORDER BY u.full_name'
);
$roles = [];
foreach (db_all('SELECT user_id, role FROM user_roles') as $r) {
    $roles[$r['user_id']][] = $r['role'];
}

$devices = push_devices_by_user();
$avantUsers = array_flip(permission_user_ids('avant'));
$tikUsers = array_flip(permission_user_ids('tikklok'));

layout_header('Team', 'team', '', 'Team');
?>
<?php if (!$members): ?>
  <p class="empty">Er zijn nog geen medewerkers.</p>
<?php else: ?>
  <div class="stack">
    <?php foreach ($members as $m):
        $list = $roles[$m['id']] ?? [];
        $role = in_array('admin', $list, true) ? 'admin' : (in_array('planner', $list, true) ? 'planner' : 'staff');
        $parts = preg_split('/\s+/', trim((string) $m['full_name'])) ?: [];
        $initials = mb_strtoupper(mb_substr($parts[0] ?? '?', 0, 1) . (isset($parts[1]) ? mb_substr($parts[1], 0, 1) : ''));
    ?>
      <div class="card"><div class="card-body">
        <div class="row">
          <span class="avatar"><?= e($initials) ?></span>
          <div>
            <strong><?= e($m['full_name'] ?: $m['email']) ?></strong>
            <p class="muted"><?= e($m['email'] ?? '') ?><?= $m['phone'] ? ' · ' . e($m['phone']) : '' ?></p>
          </div>
          <span class="badge badge-soft"><?= e(ROLE_LABEL[$role]) ?></span>
          <span class="spacer muted"><?= (int) $m['open_count'] ?> open · <?= (int) $m['total'] ?> totaal</span>
        </div>
        <?php if (is_admin()): ?>
        <label class="switch-row team-perm">
          <span class="switch"><input type="checkbox" role="switch" data-perm="avant" data-user="<?= e($m['id']) ?>" <?= isset($avantUsers[$m['id']]) ? 'checked' : '' ?>><span class="switch-track"></span></span>
          <span><strong>Toegang tot Avant</strong><small>Mag de urenteller en het onderhoud van de Avant zien en bedienen.</small></span>
        </label>
        <label class="switch-row team-perm">
          <span class="switch"><input type="checkbox" role="switch" data-perm="tikklok" data-user="<?= e($m['id']) ?>" <?= isset($tikUsers[$m['id']]) ? 'checked' : '' ?>><span class="switch-track"></span></span>
          <span><strong>Moet intikken (Strobbo)</strong><small>Toont de Strobbo-tikklok bovenaan de planning tot er die dag is ingetikt.</small></span>
        </label>
        <?php endif; ?>
        <?php $dv = $devices[$m['id']] ?? []; ?>
        <details class="dev-details">
          <summary><span class="dev-pill<?= $dv ? ' is-on' : '' ?>">🔔 <?= $dv ? count($dv) . ' ' . (count($dv) === 1 ? 'toestel' : 'toestellen') : 'Geen push' ?></span></summary>
          <?= render_device_list($dv) ?>
        </details>
      </div></div>
    <?php endforeach; ?>
  </div>
<?php endif; ?>
<?php if (is_admin()): ?>
<script>
document.addEventListener('change', async (ev) => {
  const el = ev.target.closest('[data-perm]');
  if (!el) return;
  try {
    const res = await fetch('/?api=permission-set', { method: 'POST', headers: { 'X-CSRF-Token': APP.csrf, 'Content-Type': 'application/json' }, body: JSON.stringify({ user_id: el.dataset.user, permission: el.dataset.perm, on: el.checked }) });
    if (!res.ok) throw new Error();
  } catch (e) { el.checked = !el.checked; alert('Opslaan van het recht lukte niet.'); }
});
</script>
<?php endif; ?>
<?php layout_footer(); ?>
