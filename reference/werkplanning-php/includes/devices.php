<?php
declare(strict_types=1);

/** Leesbare naam voor een toestel op basis van de browsergegevens. */
function device_label(?string $ua): string
{
    $ua = (string) $ua;
    if ($ua === '') return 'Onbekend toestel';
    $os = 'Onbekend systeem';
    if (preg_match('/iPhone/i', $ua)) $os = 'iPhone';
    elseif (preg_match('/iPad/i', $ua)) $os = 'iPad';
    elseif (preg_match('/Android/i', $ua)) $os = 'Android';
    elseif (preg_match('/Windows/i', $ua)) $os = 'Windows-pc';
    elseif (preg_match('/Macintosh|Mac OS X/i', $ua)) $os = 'Mac';
    elseif (preg_match('/Linux/i', $ua)) $os = 'Linux';
    $br = 'browser';
    if (preg_match('/EdgA?\//', $ua)) $br = 'Edge';
    elseif (preg_match('/SamsungBrowser/', $ua)) $br = 'Samsung Internet';
    elseif (preg_match('/OPR\//', $ua)) $br = 'Opera';
    elseif (preg_match('/Firefox|FxiOS/', $ua)) $br = 'Firefox';
    elseif (preg_match('/Chrome|CriOS/', $ua)) $br = 'Chrome';
    elseif (preg_match('/Safari/', $ua)) $br = 'Safari';
    return $os . ' · ' . $br;
}

/** UTC-tijdstip uit de database als lokale, korte tekst. */
function device_when(?string $utc): string
{
    if (!$utc) return '–';
    try {
        $tz = new DateTimeZone('Europe/Brussels');
        $d = (new DateTimeImmutable($utc, new DateTimeZone('UTC')))->setTimezone($tz);
        $today = new DateTimeImmutable('today', $tz);
        $day = $d->format('Y-m-d');
        if ($day === $today->format('Y-m-d')) return 'Vandaag ' . $d->format('H:i');
        if ($day === $today->modify('-1 day')->format('Y-m-d')) return 'Gisteren ' . $d->format('H:i');
        return $d->format('d-m-Y H:i');
    } catch (Throwable $e) {
        return (string) $utc;
    }
}

/** Alle pushtoestellen, gegroepeerd per gebruiker-id. */
function push_devices_by_user(): array
{
    $out = [];
    foreach (db_all('SELECT id, user_id, user_agent, created_at, last_seen_at FROM push_subscriptions ORDER BY last_seen_at DESC') as $r) {
        $out[$r['user_id']][] = $r;
    }
    return $out;
}

/** HTML-lijst met toestellen + ontkoppelknop. */
function render_device_list(array $devices): string
{
    if (!$devices) return '<p class="muted dev-empty">Geen toestellen met pushmeldingen.</p>';
    $h = '<ul class="dev-list">';
    foreach ($devices as $d) {
        $h .= '<li class="dev-item" data-dev="' . e($d['id']) . '">'
            . '<div class="dev-main"><strong>' . e(device_label($d['user_agent'])) . '</strong>'
            . '<span class="muted">Laatst actief: ' . e(device_when($d['last_seen_at'])) . ' · gekoppeld ' . e(device_when($d['created_at'])) . '</span></div>'
            . '<button type="button" class="btn btn-outline btn-sm dev-del" data-push-del="' . e($d['id']) . '" aria-label="Toestel ontkoppelen">Ontkoppel</button>'
            . '</li>';
    }
    return $h . '</ul>';
}
