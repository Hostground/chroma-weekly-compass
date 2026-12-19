<?php
declare(strict_types=1);

if (PHP_VERSION_ID < 80100) {
    http_response_code(500);
    exit('PHP 8.1 of nieuwer is vereist.');
}

define('APP_ROOT', dirname(__DIR__));

$configFile = APP_ROOT . '/config.php';
if (!is_file($configFile)) {
    http_response_code(500);
    exit('config.php ontbreekt. Kopieer config.example.php naar config.php en vul je gegevens in.');
}

/** @var array<string,mixed> $config */
$config = require $configFile;
$GLOBALS['config'] = $config;

date_default_timezone_set('UTC');

require_once __DIR__ . '/helpers.php';
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/settings.php';
require_once __DIR__ . '/auth.php';
require_once __DIR__ . '/app-tokens.php';
require_once __DIR__ . '/assignees.php';
require_once __DIR__ . '/webauthn.php';
require_once __DIR__ . '/mail.php';
require_once __DIR__ . '/notify.php';
require_once __DIR__ . '/notifications.php';
require_once __DIR__ . '/digest.php';
require_once __DIR__ . '/deliveries.php';
require_once __DIR__ . '/reports.php';
require_once __DIR__ . '/feedback.php';
require_once __DIR__ . '/telegram.php';
require_once __DIR__ . '/account.php';
require_once __DIR__ . '/calendar.php';
require_once __DIR__ . '/update.php';
require_once __DIR__ . '/backup.php';
require_once __DIR__ . '/cleanup.php';
require_once __DIR__ . '/recurring.php';
require_once __DIR__ . '/absences.php';
require_once __DIR__ . '/absence-mail.php';
require_once __DIR__ . '/mail-queue.php';
require_once __DIR__ . '/task-messages.php';
require_once __DIR__ . '/weekly.php';
require_once __DIR__ . '/monthly.php';
require_once __DIR__ . '/machines.php';
require_once __DIR__ . '/tikklok.php';
require_once __DIR__ . '/activity.php';
require_once __DIR__ . '/media.php';
