<?php
declare(strict_types=1);

require __DIR__ . '/includes/bootstrap.php';
// 1.10.36: verzoeken van de Android-app gebruiken een eigen sleutel in plaats van een sessie.
if (!app_request_begin()) {
    start_session();
}

if (!db_installed()) {
    if (is_file(__DIR__ . '/install.php')) {
        redirect('/install.php');
    }
    http_response_code(500);
    exit('De database is nog niet geïnstalleerd.');
}

// API-verzoeken
if (isset($_GET['api'])) {
    ob_start();
    ini_set('display_errors', '0');
    try {
        require __DIR__ . '/api.php';
    } catch (Throwable $e) {
        error_log('API-fout: ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
        json_out(['error' => 'Serverfout: ' . mb_substr($e->getMessage(), 0, 200)], 500);
    }
    exit;
}

$page = (string) ($_GET['page'] ?? 'planning');
$user = current_user();

$publicPages = ['login', 'wachtwoord-vergeten', 'wachtwoord-herstellen', 'uitloggen'];

if ($page === 'uitloggen') {
    logout();
    redirect('/?page=login');
}

require_once __DIR__ . '/includes/digest.php';
require_once __DIR__ . '/includes/share.php';
if (!$user && !in_array($page, $publicPages, true)) {
    if (share_is_bot()) {
        share_preview($page);
    }
    if (($ret = safe_return($_SERVER['REQUEST_URI'] ?? '')) && $ret !== '/') {
        $_SESSION['return_to'] = $ret;
    }
    redirect('/?page=login');
}
if ($user && in_array($page, ['login', 'wachtwoord-vergeten'], true)) {
    redirect('/?page=planning');
}

$routes = [
    'login' => 'login.php',
    'wachtwoord-vergeten' => 'forgot.php',
    'wachtwoord-herstellen' => 'reset.php',
    'planning' => 'planning.php',
    'kalender' => 'kalender.php',
    'taak' => 'taak.php',
    'terugkerend' => 'terugkerend.php',
    'team' => 'team.php',
    'instellingen' => 'instellingen.php',
    'account' => 'account.php',
    'maandoverzicht' => 'maandoverzicht.php',
    'avant' => 'avant.php',
    'afwezigheid' => 'afwezigheid.php',
    'meldingen' => 'meldingen.php',
    'activiteit' => 'activiteit.php',
    'media' => 'media.php',
];

$file = $routes[$page] ?? null;
if ($file === null) {
    http_response_code(404);
    $file = 'not-found.php';
}

require __DIR__ . '/pages/' . $file;
