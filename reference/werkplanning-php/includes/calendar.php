<?php
declare(strict_types=1);

/**
 * Persoonlijk agenda-abonnement (iCal-feed) voor Google Agenda, Apple, Outlook.
 * Elke gebruiker heeft een geheime token in users.calendar_token.
 */

function ensure_calendar_columns(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    try {
        if (!db_one("SHOW COLUMNS FROM users LIKE 'calendar_token'")) {
            db_run('ALTER TABLE users ADD COLUMN calendar_token VARCHAR(64) NULL');
        }
    } catch (Throwable) {
    }
}

function calendar_token(string $userId, bool $renew = false): string
{
    ensure_calendar_columns();
    if (!$renew) {
        $row = db_one('SELECT calendar_token FROM users WHERE id = ?', [$userId]);
        $tok = (string) ($row['calendar_token'] ?? '');
        if ($tok !== '') return $tok;
    }
    $tok = bin2hex(random_bytes(24));
    db_run('UPDATE users SET calendar_token = ? WHERE id = ?', [$tok, $userId]);
    return $tok;
}

function calendar_feed_url(string $userId): string
{
    return base_url('/ical.php?t=' . calendar_token($userId));
}

function calendar_user_by_token(string $token): ?array
{
    ensure_calendar_columns();
    if (!preg_match('/^[a-f0-9]{48}$/', $token)) return null;
    $row = db_one('SELECT id, full_name, email, calendar_token FROM users WHERE calendar_token = ? AND deactivated_at IS NULL', [$token]);
    if (!$row || !hash_equals((string) $row['calendar_token'], $token)) return null;
    $roles = array_column(db_all('SELECT role FROM user_roles WHERE user_id = ?', [$row['id']]), 'role');
    $row['is_planner'] = in_array('admin', $roles, true) || in_array('planner', $roles, true);
    return $row;
}

function ics_escape(string $s): string
{
    $s = str_replace(["\\", ';', ',', "\r\n", "\n", "\r"], ["\\\\", '\\;', '\\,', '\\n', '\\n', ''], $s);
    return $s;
}

function ics_fold(string $line): string
{
    $out = '';
    while (strlen($line) > 75) {
        $cut = 75;
        // niet midden in een UTF-8-teken knippen
        while ($cut > 0 && (ord($line[$cut]) & 0xC0) === 0x80) $cut--;
        $out .= substr($line, 0, $cut) . "\r\n ";
        $line = substr($line, $cut);
    }
    return $out . $line . "\r\n";
}

function calendar_build_ics(array $user): string
{
    $settings = app_settings();
    $ds = (int) ($settings['day_start_hour'] ?? 7);
    $de = (int) ($settings['day_end_hour'] ?? 19);
    $tz = app_timezone();
    $utc = new DateTimeZone('UTC');
    $from = (new DateTimeImmutable('now', $utc))->modify('-30 days')->format('Y-m-d H:i:s');
    $to = (new DateTimeImmutable('now', $utc))->modify('+180 days')->format('Y-m-d H:i:s');

    $params = [$from, $to];
    $sql = 'SELECT * FROM tasks WHERE starts_at >= ? AND starts_at < ?';
    if (empty($user['is_planner'])) {
        $sql .= ' AND ' . task_owned_sql();
        $params[] = $user['id'];
        $params[] = $user['id'];
    }
    $tasks = db_all($sql . ' ORDER BY starts_at', $params);
    $names = [];
    foreach (db_all('SELECT id, full_name, email FROM users') as $u) {
        $names[$u['id']] = $u['full_name'] ?: $u['email'];
    }

    $host = parse_url(base_url(), PHP_URL_HOST) ?: 'werkplanning';
    $calName = 'Werkplanning' . (!empty($settings['company_name']) ? ' – ' . $settings['company_name'] : '');
    $now = gmdate('Ymd\THis\Z');

    $lines = [
        'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Werkplanning//NL', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
        'X-WR-CALNAME:' . ics_escape($calName), 'X-WR-TIMEZONE:' . $tz->getName(), 'X-PUBLISHED-TTL:PT1H', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    ];
    foreach ($tasks as $t) {
        $s = new DateTimeImmutable((string) $t['starts_at'], $utc);
        $e = new DateTimeImmutable((string) $t['ends_at'], $utc);
        $ls = $s->setTimezone($tz);
        $le = $e->setTimezone($tz);
        $sameDay = $ls->format('Y-m-d') === $le->format('Y-m-d');
        // Taak zonder tijd: hele werkdag, start om middernacht, of geen eindtijd/duur
        $allDay = task_is_all_day($t)
            || ($sameDay && $ls->format('H:i') === sprintf('%02d:00', $ds) && $le->format('H:i') === sprintf('%02d:00', $de))
            || in_array($ls->format('H:i'), ['00:00', '01:00', '02:00'], true) && in_array($le->format('H:i'), ['00:00', '01:00', '02:00', '23:59'], true)
            || $e <= $s;

        $title = (string) $t['title'];
        if (!empty($user['is_planner']) && $t['assignee_id'] && $t['assignee_id'] !== $user['id']) {
            $title .= ' (' . ($names[$t['assignee_id']] ?? '') . ')';
        }
        if ($t['status'] === 'done') $title = '✓ ' . $title;
        $link = base_url('/?page=taak&id=' . rawurlencode((string) $t['id']));
        $desc = trim((string) $t['description']);
        $desc = ($desc !== '' ? $desc . "\n\n" : '') . $link;

        $lines[] = 'BEGIN:VEVENT';
        // "-d2": nieuwe UID zodat Google oude (tijdgebonden) versies niet hergebruikt
        $lines[] = 'UID:task-' . $t['id'] . '-d3@' . $host;
        $lines[] = 'DTSTAMP:' . $now;
        if ($allDay) {
            $lines[] = 'DTSTART;VALUE=DATE:' . $ls->format('Ymd');
            $lines[] = 'DTEND;VALUE=DATE:' . $ls->modify('+1 day')->format('Ymd');
            $lines[] = 'TRANSP:TRANSPARENT';
            $lines[] = 'X-MICROSOFT-CDO-ALLDAYEVENT:TRUE';
        } else {
            $lines[] = 'DTSTART:' . $s->format('Ymd\THis\Z');
            $lines[] = 'DTEND:' . ($e > $s ? $e : $s->modify('+1 hour'))->format('Ymd\THis\Z');
        }
        $lines[] = 'SUMMARY:' . ics_escape($title);
        $lines[] = 'DESCRIPTION:' . ics_escape($desc);
        if (!empty($t['address'])) $lines[] = 'LOCATION:' . ics_escape((string) $t['address']);
        $lines[] = 'URL:' . $link;
        $lines[] = 'STATUS:CONFIRMED';
        $lines[] = 'END:VEVENT';
    }
    $lines[] = 'END:VCALENDAR';
    return implode('', array_map('ics_fold', $lines));
}
