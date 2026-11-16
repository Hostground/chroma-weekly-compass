<?php
declare(strict_types=1);

/*
 * Bevestigen met één klik vanuit een e-mail.
 * Geen aanmelding nodig: de link bevat een unieke, ondertekende sleutel per taak en medewerker.
 */

require __DIR__ . '/includes/bootstrap.php';

$result = confirm_task_by_link(
    (string) ($_GET['t'] ?? ''),
    (string) ($_GET['u'] ?? ''),
    (string) ($_GET['k'] ?? '')
);

if (!$result['ok']) {
    http_response_code(400);
}

$company = app_settings()['company_name'] ?? 'Werkplanning';
header('Content-Type: text/html; charset=utf-8');
?><!doctype html>
<html lang="nl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title><?= e($result['ok'] ? 'Taak bevestigd' : 'Bevestigen lukte niet') ?></title>
<style>
  body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center;
         font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; background:#f4f5f7; color:#1f2430; padding:24px; }
  .card { background:#fff; border-radius:16px; padding:28px 24px; max-width:360px; width:100%;
          box-shadow:0 10px 30px rgba(15,23,42,.08); text-align:center; }
  .mark { width:56px; height:56px; border-radius:50%; margin:0 auto 16px; display:flex; align-items:center;
          justify-content:center; font-size:28px; color:#fff; }
  .ok { background:#16a34a; } .bad { background:#dc2626; }
  h1 { font-size:18px; margin:0 0 8px; } p { margin:0; color:#5b6474; font-size:15px; line-height:1.45; }
  small { display:block; margin-top:18px; color:#98a1b3; }
</style>
</head>
<body>
  <div class="card">
    <div class="mark <?= $result['ok'] ? 'ok' : 'bad' ?>"><?= $result['ok'] ? '&#10003;' : '!' ?></div>
    <h1><?= e($result['title'] !== '' ? $result['title'] : $company) ?></h1>
    <p><?= e($result['message']) ?></p>
    <small>Je kunt dit venster sluiten.</small>
  </div>
  <script>setTimeout(function(){ try { window.close(); } catch (e) {} }, 2500);</script>
</body>
</html>
