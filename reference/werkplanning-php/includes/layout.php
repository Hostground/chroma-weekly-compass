<?php
declare(strict_types=1);

function icon(string $name, string $class = 'icon'): string
{
    $paths = [
        'help-circle' => '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
        'refresh-cw' => '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
        'calendar-days' => '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/><path d="M8 14h.01"/><path d="M12 14h.01"/><path d="M16 14h.01"/><path d="M8 18h.01"/><path d="M12 18h.01"/>',
        'calendar-range' => '<rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4"/><path d="M3 10h18"/><path d="M8 2v4"/><path d="M17 14h-6"/><path d="M13 18H7"/>',
        'gauge' => '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
        'users' => '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
        'settings' => '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
        'hard-hat' => '<path d="M2 18a1 1 0 0 0 1 1h18a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v2z"/><path d="M10 10V5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v5"/><path d="M4 15v-3a6 6 0 0 1 6-6"/><path d="M14 6a6 6 0 0 1 6 6v3"/>',
        'log-out' => '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/>',
        'fingerprint' => '<path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4"/><path d="M14 13.12c0 2.38 0 6.38-1 8.88"/><path d="M17.29 21.02c.12-.6.43-2.3.5-3.02"/><path d="M2 12a10 10 0 0 1 18-6"/><path d="M2 16h.01"/><path d="M21.8 16c.2-2 .131-5.354 0-6"/><path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2"/><path d="M8.65 22c.21-.66.45-1.32.57-2"/><path d="M9 6.8a6 6 0 0 1 9 5.2v2"/>',
        'plus' => '<path d="M5 12h14"/><path d="M12 5v14"/>',
        'download' => '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
        'chevron-left' => '<path d="m15 18-6-6 6-6"/>',
        'chevron-right' => '<path d="m9 18 6-6-6-6"/>',
        'map-pin' => '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
        'clock' => '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
        'check-circle' => '<path d="M21.801 10A10 10 0 1 1 17 3.335"/><path d="m9 11 3 3L22 4"/>',
        'bell' => '<path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/>',
        'image-plus' => '<path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7"/><path d="M16 5h6"/><path d="M19 2v6"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
        'trash' => '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
        'arrow-left' => '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
        'wrench-plus' => '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/><path d="M19 15v6"/><path d="M16 18h6"/>',
        'camera' => '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>',
        'repeat' => '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
'search' => '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
        'maximize' => '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>',
        'minimize' => '<path d="M8 3v3a2 2 0 0 1-2 2H3"/><path d="M21 8h-3a2 2 0 0 1-2-2V3"/><path d="M3 16h3a2 2 0 0 1 2 2v3"/><path d="M16 21v-3a2 2 0 0 1 2-2h3"/>',
        'mail' => '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
        'smartphone' => '<rect width="14" height="20" x="5" y="2" rx="2" ry="2"/><path d="M12 18h.01"/>',
        'send' => '<path d="M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z"/><path d="m21.854 2.147-10.94 10.939"/>',
        'check' => '<path d="M20 6 9 17l-5-5"/>',
        'message-alert' => '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M12 7v4"/><path d="M12 15h.01"/>',
    ];
    $d = $paths[$name] ?? '';
    return '<svg class="' . e($class) . '" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' . $d . '</svg>';
}

function layout_header(string $title, string $active, string $actionsHtml = '', string $pageTitle = ''): void
{
    $settings = app_settings();
    $user = current_user();
    $name = $user['full_name'] ?: ($user['email'] ?? '');
    $parts = preg_split('/\s+/', trim((string) $name)) ?: [];
    $initials = mb_strtoupper(mb_substr($parts[0] ?? '?', 0, 1) . (isset($parts[1]) ? mb_substr($parts[1], 0, 1) : ''));
    $nav = [
        ['planning', 'Planning', 'calendar-days', true],
        ['kalender', 'Kalender', 'calendar-range', true],
        ['terugkerend', 'Terugkerend', 'repeat', is_planner()],
        ['team', 'Team', 'users', is_planner()],
        ['avant', 'Avant', 'gauge', has_permission('avant')],
        ['instellingen', 'Instellingen', 'settings', is_admin()],
    ];
    ?>
<!doctype html>
<html lang="nl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<title><?= e($title) ?> — <?= e($settings['company_name']) ?></title>
<meta name="description" content="Planning en opvolging van taken voor <?= e($settings['company_name']) ?>.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Roboto:wght@300;400;500&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/app.css?v=<?= e(app_version()) ?>">
<script src="/assets/scroll-position.js?v=<?= e(app_version()) ?>"></script>
<link rel="manifest" href="/manifest.php">
<meta name="theme-color" content="#fbf9f5">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="<?= e($settings['company_name']) ?>">
<link rel="apple-touch-icon" href="/assets/icons/apple-touch-icon.png?v=<?= e(app_version()) ?>">
<link rel="icon" type="image/png" sizes="192x192" href="/assets/icons/icon-192.png?v=<?= e(app_version()) ?>">
<script>window.APP = <?= json_encode([
    'csrf' => csrf_token(),
    'role' => user_role(),
    'userId' => user_id(),
    'version' => app_version(),
    'settings' => $settings,
    'mapsKey' => config('maps.browser_key', ''),
    'firebase' => [
        'apiKey' => config('firebase.web_api_key', ''),
        'projectId' => config('firebase.project_id', ''),
        'appId' => config('firebase.app_id', ''),
        'vapidKey' => config('firebase.vapid_key', ''),
    ],
], JSON_UNESCAPED_SLASHES) ?>;</script>
</head>
<body>
<div id="wp-splash" aria-hidden="true"><svg viewBox="0 0 400 190" class="wp-splash-logo"><g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
<path pathLength="1" d="M22 40H160M10 78H168M10 132H380M232 93H380M232 108H380"/>
<path pathLength="1" d="M160 50L166 22H228L234 50ZM160 50H234M168 50V132M228 50V132M168 78H228"/>
<path pathLength="1" d="M180 78A18 16 0 0 1 216 78M196 64H204V72H196Z"/>
<path pathLength="1" d="M172 82L186 86V132M224 82L208 86V128"/></g>
<text x="200" y="176" text-anchor="middle" class="wp-splash-name"><?= e(mb_strtoupper($settings['company_name'])) ?></text></svg><div class="wp-splash-bar"></div></div>
<script>(function(){var k='wp-splash-hour',n=new Date(),d=n.toDateString()+' '+n.getHours(),seen;try{seen=localStorage.getItem(k)===d;localStorage.setItem(k,d)}catch(e){}var s=document.getElementById('wp-splash');if(seen){s.remove();return}var h=function(){var s=document.getElementById('wp-splash');if(s){s.classList.add('out');setTimeout(function(){s.remove()},500)}};addEventListener('load',function(){setTimeout(h,1600)});setTimeout(h,4500)})()</script>
<div class="app">
<header class="topbar">
  <a class="brand" href="/?page=planning">
    <?php if ($settings['logo_url']): ?>
      <img src="<?= e($settings['logo_url']) ?>" alt="Logo van <?= e($settings['company_name']) ?>" class="brand-logo">
    <?php else: ?>
      <span class="brand-mark"><img src="/assets/brand-mark.png?v=<?= e(app_version()) ?>" alt="" width="24" height="24"></span>
    <?php endif; ?>
    <span class="brand-name"><?= e($settings['company_name']) ?></span>
  </a>
  <nav class="nav nav-desktop">
    <?php foreach ($nav as [$slug, $label, $ico, $show]): if (!$show) continue; ?>
      <a class="nav-link<?= $active === $slug ? ' is-active' : '' ?>" href="/?page=<?= $slug ?>"><?= icon($ico) ?><?= e($label) ?></a>
    <?php endforeach; ?>
  </nav>
  <div class="topbar-right">
    <?php if ($user && has_permission('tikklok')): ?><button type="button" class="btn btn-sm tik-btn" data-tik-open aria-label="Tikklok"><?= icon('clock') ?><span data-tik-time>…</span></button><?php endif; ?>
    <button type="button" class="btn btn-ghost btn-icon search-btn" data-search-open aria-label="Zoeken" title="Zoeken (Ctrl+K)"><?= icon('search') ?><kbd class="search-kbd">Ctrl K</kbd></button>
    <button type="button" class="btn btn-sm report-btn" data-report-open aria-label="Problemen" title="Problemen melden"><?= icon('wrench-plus') ?><span class="report-btn-label">Problemen</span><span class="report-badge" data-report-count hidden></span></button>
    <div class="notif" data-notif>
      <button type="button" class="btn btn-ghost btn-icon notif-btn" data-notif-toggle aria-label="Notificaties">
        <?= icon('bell') ?>
        <span class="notif-badge" data-notif-count hidden>0</span>
      </button>
      <div class="notif-panel card" data-notif-panel hidden>
        <div class="notif-head">
          <p class="notif-title">Notificaties</p>
          <div class="notif-head-actions">
            <button type="button" class="btn-link" data-notif-read-all>Alles gelezen</button>
            <button type="button" class="btn-link" data-notif-clear>Wissen</button>
            <button type="button" class="notif-close" data-notif-close aria-label="Sluiten">&times;</button>
          </div>
        </div>
        <div class="push-status" data-push-status hidden>
          <span hidden class="ps ps-off"><button type="button" class="btn btn-sm" data-enable-push>🔔 Pushmeldingen aanzetten op dit toestel</button></span>
          <span hidden class="ps ps-on">✓ Pushmeldingen actief op dit toestel</span>
          <span hidden class="ps ps-blocked">⚠️ Meldingen zijn geblokkeerd in je browser. Sta ze toe via het slotje naast het adres en herlaad de pagina.</span>
          <span hidden class="ps ps-unsupported">Deze browser ondersteunt geen pushmeldingen. Op iPhone: zet de app eerst op je beginscherm.</span>
          <span hidden class="ps ps-iframe">Open de app in een eigen tabblad om meldingen te gebruiken.</span>
        </div>
        <div class="notif-list" data-notif-list>
          <p class="notif-empty">Laden…</p>
        </div>
      </div>
    </div>
    <div class="user-menu" data-user-menu>
      <button type="button" class="user-menu-btn" data-user-menu-btn aria-haspopup="true" aria-expanded="false">
        <span class="who">
          <span class="who-name"><?= e($name) ?></span>
          <span class="who-role"><?= e(ROLE_LABEL[user_role()] ?? '') ?></span>
        </span>
        <span class="avatar"><?= e($initials) ?></span>
      </button>
      <div class="user-menu-pop" data-user-menu-pop hidden>
        <div class="user-menu-head">
          <p class="who-name"><?= e($name) ?></p>
          <p class="who-role"><?= e((string) (current_user()['email'] ?? '')) ?> · <?= e(ROLE_LABEL[user_role()] ?? '') ?></p>
        </div>
        <a class="user-menu-item" href="/?page=account"><?= icon('settings') ?>Mijn account</a>
        <a class="user-menu-item" href="#" data-tour-start><?= icon('help-circle') ?>Rondleiding</a>
        <a class="user-menu-item" href="/?page=afwezigheid"><?= icon('calendar-range') ?>Afwezigheid<?php if (is_planner() && ($absN = absence_pending_count()) > 0): ?><span class="abs-menu-count" title="Te beoordelen"><?= $absN ?></span><?php endif; ?></a>
        <button type="button" class="user-menu-item" data-feedback-open><?= icon('message-alert') ?>Probleem of idee melden</button>
        <?php if (is_admin()): ?><a class="user-menu-item" href="/?page=meldingen"><?= icon('message-alert') ?>Gemelde problemen &amp; ideeën</a>
        <a class="user-menu-item" href="/?page=activiteit"><?= icon('clock') ?>Activiteitenlog</a>
        <a class="user-menu-item" href="/?page=media"><?= icon('image-plus') ?>Mediabibliotheek</a><?php endif; ?>
        <button type="button" class="user-menu-item" data-bio-manage hidden><?= icon('fingerprint') ?>Aanmelden met vingerafdruk</button>
        <a class="user-menu-item is-danger" href="/?page=uitloggen"><?= icon('log-out') ?>Uitloggen</a>
      </div>
    </div>
  </div>
</header>
<nav class="nav nav-mobile">
  <?php foreach ($nav as [$slug, $label, $ico, $show]): if (!$show) continue; ?>
    <a class="nav-link<?= $active === $slug ? ' is-active' : '' ?>" href="/?page=<?= $slug ?>"><?= icon($ico) ?><?= e($label) ?></a>
  <?php endforeach; ?>
</nav>
<main class="main">
  <div class="page-head">
    <h1><?= e($pageTitle !== '' ? $pageTitle : $title) ?></h1>
    <div class="page-actions"><?= $actionsHtml ?></div>
  </div>
<?php if (is_planner() && $active !== 'maandoverzicht' && ($mp = monthly_pending((string) (current_user()['id'] ?? '')))): ?>
  <a class="monthly-banner" href="/?page=maandoverzicht&amp;m=<?= e($mp['month_key']) ?>">🗓️ Het maandoverzicht automatische taken (<?= e(monthly_label($mp['month_key'])) ?>) wacht op je bevestiging. <strong>Bekijken</strong></a>
<?php endif; ?>
<?php
}

function layout_footer(array $scripts = []): void
{
    ?>
</main>
</div>
<div id="toasts" class="toasts"></div>
<script src="/assets/app.js?v=<?= e(app_version()) ?>"></script>
<script src="/assets/assignee-times.js?v=<?= e(app_version()) ?>"></script>
<script src="/assets/task-category.js?v=<?= e(app_version()) ?>"></script>
<script src="/assets/color-wheel.js?v=<?= e(app_version()) ?>"></script>
<script src="/assets/vingerafdruk.js?v=<?= e(app_version()) ?>"></script>
<?php if (current_user() && has_permission('avant') && (string) ($_GET['page'] ?? 'planning') !== 'avant'): ?>
<script src="/assets/avant-snel.js?v=<?= e(app_version()) ?>"></script>
<?php endif; ?>
<?php if (current_user()): ?>
<script src="/assets/calendar-filters.js?v=<?= e(app_version()) ?>"></script>
<script src="/assets/absence-utils.js?v=<?= e(app_version()) ?>"></script>
<script src="/assets/afwezigheid.js?v=<?= e(app_version()) ?>"></script>
<script src="/assets/afwezig-markering.js?v=<?= e(app_version()) ?>"></script>
<script>window.SEARCH_CTX = <?= json_encode(['planner' => is_planner(), 'avant' => has_permission('avant'), 'me' => (string) user_id()]) ?>;</script>
<script src="/assets/search-parse.js?v=<?= e(app_version()) ?>"></script>
<script src="/assets/zoeken.js?v=<?= e(app_version()) ?>"></script>
<script src="/assets/feedback.js?v=<?= e(app_version()) ?>"></script>
<script src="/assets/rondleiding.js?v=<?= e(app_version()) ?>"></script>
<?php if (is_admin()): ?>
<script src="/assets/mail-queue.js?v=<?= e(app_version()) ?>"></script>
<?php endif; ?>
<?php if (has_permission('tikklok')): ?>
<script>window.TIKKLOK = <?= json_encode(tikklok_state((string) user_id()) + ['url' => TIKKLOK_URL, 'autoOpen' => (string) ($_GET['page'] ?? 'planning') === 'planning'], JSON_UNESCAPED_SLASHES) ?>;</script>
<script src="/assets/tikklok.js?v=<?= e(app_version()) ?>"></script>
<script src="/assets/pwa.js?v=<?= e(app_version()) ?>"></script>
<?php endif; ?>
<?php endif; ?>
<?php foreach ($scripts as $script): ?>
<script src="/assets/<?= e($script) ?>?v=<?= e(app_version()) ?>"></script>
<?php endforeach; ?>
</body>
</html>
<?php
}

function auth_page_start(string $title): void
{
    $settings = app_settings();
    ?>
<!doctype html>
<html lang="nl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<title><?= e($title) ?> — <?= e($settings['company_name']) ?></title>
<meta name="description" content="Meld je aan bij <?= e($settings['company_name']) ?> om je planning te bekijken.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Roboto:wght@300;400;500&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/app.css?v=<?= e(app_version()) ?>">
<link rel="manifest" href="/manifest.php">
<meta name="theme-color" content="#fbf9f5">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="<?= e($settings['company_name']) ?>">
<link rel="apple-touch-icon" href="/assets/icons/apple-touch-icon.png?v=<?= e(app_version()) ?>">
<link rel="icon" type="image/png" sizes="192x192" href="/assets/icons/icon-192.png?v=<?= e(app_version()) ?>">
</head>
<body class="auth-body">
<div class="auth-wrap">
  <div class="auth-card card">
    <div class="auth-brand">
      <?php if ($settings['logo_url']): ?>
        <img src="<?= e($settings['logo_url']) ?>" alt="Logo" class="brand-logo">
      <?php else: ?>
        <span class="brand-mark"><img src="/assets/brand-mark.png?v=<?= e(app_version()) ?>" alt="" width="24" height="24"></span>
      <?php endif; ?>
      <span class="brand-name"><?= e($settings['company_name']) ?></span>
    </div>
<?php
}

function auth_page_end(): void
{
    ?>
  </div>
</div>
</body>
</html>
<?php
}
