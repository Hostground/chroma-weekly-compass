<?php
declare(strict_types=1);
require_once __DIR__ . '/../includes/layout.php';

$me = require_planner(false);
ensure_monthly_tables();
$monthKey = preg_match('/^\d{4}-\d{2}$/', (string) ($_GET['m'] ?? '')) ? (string) $_GET['m'] : (new DateTimeImmutable('now', app_timezone()))->format('Y-m');
$row = db_one('SELECT * FROM monthly_review WHERE user_id = ? AND month_key = ?', [$me['id'], $monthKey]);
$items = monthly_items($monthKey);

// Afdrukbare versie (Opslaan als PDF via de printdialoog van de browser).
if (!empty($_GET['print'])) {
    $first = new DateTimeImmutable($monthKey . '-01', app_timezone());
    $dayNames = ['maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag', 'zondag'];
    $mon = MONTHLY_MONTHS[(int) $first->format('n') - 1];
    $title = 'Automatische taken – ' . monthly_label($monthKey);
    header('Content-Type: text/html; charset=utf-8');
    ?><!doctype html><html lang="nl"><head><meta charset="utf-8"><title><?= e($title) ?></title>
<style>
body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#111;margin:2rem;font-size:11pt}
h1{font-size:18pt;margin:0 0 .25rem}.sub{color:#555;margin:0 0 1.25rem}
table{width:100%;border-collapse:collapse}th,td{text-align:left;vertical-align:top;padding:.45rem .5rem;border-bottom:1px solid #ccc}
th{background:#f1f1f1;font-size:9.5pt;text-transform:uppercase;letter-spacing:.03em}tr{page-break-inside:avoid}
ul{margin:0;padding-left:1rem}.bar{margin-bottom:1rem}.bar button{padding:.5rem 1rem;font-size:11pt;cursor:pointer}
@media print{.bar{display:none}body{margin:0}@page{margin:15mm}}
</style></head><body>
<div class="bar"><button onclick="window.print()">Opslaan als PDF / afdrukken</button></div>
<h1><?= e($title) ?></h1>
<p class="sub"><?= count($items) ?> taken · afgedrukt op <?= e((new DateTimeImmutable('now', app_timezone()))->format('d-m-Y H:i')) ?></p>
<table><thead><tr><th>Taak</th><th>Medewerker</th><th>Geplande datums</th></tr></thead><tbody>
<?php if (!$items): ?><tr><td colspan="3">Geen automatische taken gepland deze maand.</td></tr><?php endif; ?>
<?php foreach ($items as $it): ?>
<tr><td><strong><?= e($it['title']) ?></strong><?= $it['todo'] ? '<br><small>Losse taak</small>' : '' ?></td>
<td><?= e($it['assignee'] ?: '—') ?></td>
<td><ul><?php foreach ($it['dates'] as $d): $dt = $first->setDate((int) $first->format('Y'), (int) $first->format('n'), $d); ?>
<li><?= e(ucfirst($dayNames[(int) $dt->format('N') - 1]) . ' ' . $d . ' ' . $mon . ' ' . $dt->format('Y')) ?><?= ($it['todo'] || !empty($it['all_day'])) ? '' : ' om ' . e(substr($it['time'], 0, 5)) ?></li>
<?php endforeach; ?></ul></td></tr>
<?php endforeach; ?>
</tbody></table>
<script>window.addEventListener('load',()=>setTimeout(()=>window.print(),300));</script>
</body></html><?php
    exit;
}

$actions = '<input type="month" id="mo-month" value="' . e($monthKey) . '" class="btn-sm" style="max-width:10rem">'
    . '<a class="btn btn-outline btn-sm" target="_blank" rel="noopener" href="/?page=maandoverzicht&amp;m=' . e($monthKey) . '&amp;print=1">📄 PDF downloaden</a>';
layout_header('Maandoverzicht', 'terugkerend', $actions, 'Automatische taken – ' . monthly_label($monthKey));
?>
<div class="card" style="margin-bottom:1rem"><div class="card-body">
  <?php if ($row && $row['seen_at']): ?>
    <p><strong>✅ Gezien</strong> op <?= e(nl_date((string) $row['seen_at'])) ?>.</p>
  <?php else: ?>
    <p>Controleer de automatische taken voor deze maand en bevestig dat je ze gezien hebt. Tot dan krijg je elke 24 uur een herinnering<?= $row && (int) $row['reminders'] > 0 ? ' (al ' . (int) $row['reminders'] . ' verstuurd)' : '' ?>.</p>
    <button class="btn" id="monthly-seen" data-month="<?= e($monthKey) ?>">Gezien</button>
  <?php endif; ?>
</div></div>

<div class="card"><div class="table-wrap"><table class="table">
  <thead><tr><th>Taak</th><th class="mo-person">Medewerker</th><th>Dagen deze maand</th></tr></thead>
  <tbody>
  <?php if (!$items): ?><tr><td colspan="3" class="muted">Geen automatische taken gepland deze maand.</td></tr><?php endif; ?>
  <?php foreach ($items as $it): ?>
    <tr>
      <td><a href="/?page=terugkerend"><?= e($it['title']) ?></a><?= $it['todo'] ? ' <span class="muted">(losse taak)</span>' : '' ?><div class="mo-person-sub muted">👤 <?= e($it['assignee'] ?: 'Niemand') ?></div></td>
      <td class="mo-person"><?= e($it['assignee'] ?: '—') ?></td>
      <td><?php $info = monthly_day_info($monthKey, $it['dates']); ?>
        <div class="mo-sum"><?= e(($info['summary'] !== '' ? $info['summary'] . ' · ' : '') . count($it['dates']) . '×') ?><?= ($it['todo'] || !empty($it['all_day'])) ? '' : ' · 🕒 ' . e(substr($it['time'], 0, 5)) ?></div>
        <div class="mo-days"><?php foreach ($info['days'] as $x): ?><span class="mo-day"><?= e($x['wd']) ?> <strong><?= (int) $x['day'] ?></strong></span><?php endforeach; ?></div>
      </td>
    </tr>
  <?php endforeach; ?>
  </tbody>
</table></div></div>
<script>
window.addEventListener('load', function () {
  const mi = document.getElementById('mo-month');
  if (mi) mi.addEventListener('change', () => { if (/^\d{4}-\d{2}$/.test(mi.value)) location.href = '/?page=maandoverzicht&m=' + mi.value; });
  const b = document.getElementById('monthly-seen');
  if (!b) return;
  b.addEventListener('click', async () => {
    b.disabled = true;
    try { await WP.api('monthly-seen', { method: 'POST', body: { month: b.dataset.month } }); WP.toast('Gemarkeerd als gezien'); setTimeout(() => location.reload(), 600); }
    catch (e) { WP.toast(e.message, true); b.disabled = false; }
  });
});
</script>
<?php layout_footer();
