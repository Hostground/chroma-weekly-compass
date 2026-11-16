<?php
declare(strict_types=1);

/** 1.10.14: gedeelde links tonen een nette preview in WhatsApp/Teams/... */

function share_sig(string $taskId): string
{
    return substr(hash_hmac('sha256', 'share:' . $taskId, confirm_secret()), 0, 16);
}

function share_is_bot(): bool
{
    $ua = (string) ($_SERVER['HTTP_USER_AGENT'] ?? '');
    return (bool) preg_match('/WhatsApp|facebookexternalhit|Facebot|TelegramBot|Slackbot|Twitterbot|LinkedInBot|Discordbot|SkypeUriPreview|Teams|MicrosoftPreview|Applebot|Iframely|Embedly|Pinterest|vkShare|redditbot|Google-PageRenderer|Viber|Signal|bot\b|preview/i', $ua);
}

/** Alleen interne, relatieve paden toestaan als terugkeeradres. */
function safe_return(?string $path): ?string
{
    $path = (string) $path;
    if ($path === '' || $path[0] !== '/' || str_starts_with($path, '//') || str_contains($path, '\\')) return null;
    if (preg_match('/[\r\n]/', $path) || preg_match('/page=(login|uitloggen|wachtwoord)/', $path)) return null;
    return $path;
}

function share_preview(string $page): never
{
    $settings = app_settings();
    $company = (string) $settings['company_name'];
    $labels = ['planning' => 'Dagplanning', 'kalender' => 'Kalender', 'terugkerend' => 'Terugkerende taken', 'team' => 'Team', 'avant' => 'Avant', 'afwezigheid' => 'Afwezigheid', 'account' => 'Mijn account', 'taak' => 'Taak'];
    $title = ($labels[$page] ?? 'Werkplanning') . ' — ' . $company;
    $desc = 'Open in de werkplanning van ' . $company . '.';
    if ($page === 'planning' && preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) ($_GET['date'] ?? ''))) {
        $title = 'Dagplanning ' . date('d-m-Y', strtotime($_GET['date'])) . ' — ' . $company;
    }
    // Taakdetails enkel bij een geldig ondertekende deellink (?s=...), nooit bij geraden id's.
    $id = (string) ($_GET['id'] ?? '');
    if ($page === 'taak' && $id !== '' && hash_equals(share_sig($id), (string) ($_GET['s'] ?? ''))) {
        $t = db_one('SELECT title, starts_at, status FROM tasks WHERE id = ?', [$id]);
        if ($t) {
            $title = 'Taak: ' . $t['title'] . ' — ' . $company;
            $st = defined('STATUS_LABEL') ? (STATUS_LABEL[$t['status']] ?? '') : '';
            $desc = 'Gepland op ' . date('d-m-Y H:i', strtotime((string) $t['starts_at'])) . ($st ? ' · ' . $st : '') . '. Meld je aan om de taak te openen.';
        }
    }
    $scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
    $base = $scheme . '://' . ($_SERVER['HTTP_HOST'] ?? '');
    $url = $base . ($_SERVER['REQUEST_URI'] ?? '/');
    $img = $base . '/assets/icons/icon-512.png?v=' . app_version();
    header('Content-Type: text/html; charset=utf-8');
    header('X-Robots-Tag: noindex');
    ?><!doctype html><html lang="nl"><head><meta charset="utf-8">
<title><?= e($title) ?></title>
<meta name="description" content="<?= e($desc) ?>">
<meta name="robots" content="noindex">
<meta property="og:type" content="website">
<meta property="og:site_name" content="<?= e($company) ?>">
<meta property="og:title" content="<?= e($title) ?>">
<meta property="og:description" content="<?= e($desc) ?>">
<meta property="og:url" content="<?= e($url) ?>">
<meta property="og:image" content="<?= e($img) ?>">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="<?= e($title) ?>">
<meta name="twitter:description" content="<?= e($desc) ?>">
<meta name="twitter:image" content="<?= e($img) ?>">
</head><body><p><?= e($title) ?></p></body></html><?php
    exit;
}
