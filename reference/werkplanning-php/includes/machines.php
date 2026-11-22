<?php
declare(strict_types=1);

/* Avant 530: urenteller, werksessies en onderhoud (v1.8.7). */

const AVANT_ID = 'avant-530';

function ensure_machine_tables(): void
{
    static $done = false;
    if ($done) {
        return;
    }
    $done = true;
    $pdo = db();
    $pdo->exec("CREATE TABLE IF NOT EXISTS user_permissions (
        user_id CHAR(36) NOT NULL,
        permission VARCHAR(32) NOT NULL,
        granted_by CHAR(36) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (user_id, permission),
        CONSTRAINT user_permissions_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS machines (
        id VARCHAR(36) NOT NULL PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        hour_meter DECIMAL(10,3) NOT NULL DEFAULT 0,
        service_interval DECIMAL(5,1) NOT NULL DEFAULT 8,
        last_service_hours DECIMAL(10,3) NOT NULL DEFAULT 0,
        service_notified_at DATETIME NULL,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS machine_sessions (
        id CHAR(36) NOT NULL PRIMARY KEY,
        machine_id VARCHAR(36) NOT NULL,
        user_id CHAR(36) NULL,
        started_at DATETIME NOT NULL,
        ended_at DATETIME NULL,
        start_hours DECIMAL(10,3) NOT NULL,
        end_hours DECIMAL(10,3) NULL,
        KEY machine_sessions_open (machine_id, ended_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS machine_logs (
        id CHAR(36) NOT NULL PRIMARY KEY,
        machine_id VARCHAR(36) NOT NULL,
        user_id CHAR(36) NULL,
        type ENUM('service','correction') NOT NULL,
        hours DECIMAL(10,3) NOT NULL,
        note VARCHAR(500) NOT NULL DEFAULT '',
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY machine_logs_m (machine_id, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->prepare("INSERT IGNORE INTO machines (id, name, hour_meter, service_interval, last_service_hours) VALUES (?, 'Avant 530', 1683.0, 8.0, 1683.0)")
        ->execute([AVANT_ID]);
    // 1.8.18: onderdelen (klepelmaaier), foto's bij standen.
    $pdo->exec("CREATE TABLE IF NOT EXISTS machine_attachments (
        id VARCHAR(36) NOT NULL PRIMARY KEY,
        machine_id VARCHAR(36) NOT NULL,
        name VARCHAR(100) NOT NULL,
        hours DECIMAL(10,3) NOT NULL DEFAULT 0,
        service_interval DECIMAL(5,1) NOT NULL DEFAULT 8,
        last_service_hours DECIMAL(10,3) NOT NULL DEFAULT 0,
        service_notified_at DATETIME NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->prepare("INSERT IGNORE INTO machine_attachments (id, machine_id, name) VALUES ('klepelmaaier', ?, 'Klepelmaaier')")->execute([AVANT_ID]);
    $add = static function (string $table, string $col, string $def) use ($pdo): void {
        try {
            $cols = array_column($pdo->query("SHOW COLUMNS FROM {$table}")->fetchAll(), 'Field');
            if (!in_array($col, $cols, true)) $pdo->exec("ALTER TABLE {$table} ADD COLUMN {$col} {$def}");
        } catch (Throwable) {
        }
    };
    $add('machine_sessions', 'attachment_id', 'VARCHAR(36) NULL');
    $add('machine_sessions', 'photo_path', 'VARCHAR(255) NULL');
    $add('machine_logs', 'attachment_id', 'VARCHAR(36) NULL');
    $add('machine_logs', 'photo_path', 'VARCHAR(255) NULL');
    // 1.8.22: tellers tot op de minuut (3 decimalen).
    foreach ([['machines', 'hour_meter', 'NOT NULL DEFAULT 0'], ['machines', 'last_service_hours', 'NOT NULL DEFAULT 0'], ['machine_sessions', 'start_hours', 'NOT NULL'], ['machine_sessions', 'end_hours', 'NULL'], ['machine_logs', 'hours', 'NOT NULL'], ['machine_attachments', 'hours', 'NOT NULL DEFAULT 0'], ['machine_attachments', 'last_service_hours', 'NOT NULL DEFAULT 0']] as [$t, $c, $d]) {
        try {
            $col = $pdo->query("SHOW COLUMNS FROM {$t} LIKE '{$c}'")->fetch();
            if ($col && stripos((string) $col['Type'], 'decimal(10,3)') === false) $pdo->exec("ALTER TABLE {$t} MODIFY {$c} DECIMAL(10,3) {$d}");
        } catch (Throwable) {
        }
    }
}

/** Alleen paden die avant-read-meter zelf aanmaakte. */
function avant_clean_photo($path): ?string
{
    $path = (string) $path;
    return preg_match('#^meter/[a-f0-9-]{36}\.(jpg|png|webp)$#', $path) ? $path : null;
}

function avant_attachments(): array
{
    ensure_machine_tables();
    return db_all('SELECT * FROM machine_attachments WHERE machine_id = ? ORDER BY name', [AVANT_ID]);
}

function avant_check_attachment(string $id, string $actorName): void
{
    $a = db_one('SELECT * FROM machine_attachments WHERE id = ?', [$id]);
    if (!$a) return;
    if ((float) $a['hours'] < (float) $a['last_service_hours'] + (float) $a['service_interval']) return;
    avant_create_service_task('attachment:' . $id, (string) $a['name'], (float) $a['hours']);
    if ($a['service_notified_at'] === null) {
        db_run('UPDATE machine_attachments SET service_notified_at = UTC_TIMESTAMP() WHERE id = ?', [$id]);
        $msg = $a['name'] . ' staat op ' . number_format((float) $a['hours'], 1, ',', '') . ' u. Het onderhoud van ' . number_format((float) $a['service_interval'], 0) . ' uur is bereikt.';
        foreach (permission_user_ids('avant') as $uid) {
            notif_add($uid, 'avant', $a['name'] . ': onderhoud nodig', $msg, $actorName);
            avant_send_service_alert($uid, $msg);
        }
    }
}

function avant_attachment_service(array $user, string $id, string $note, ?float $interval): void
{
    $a = db_one('SELECT * FROM machine_attachments WHERE id = ?', [$id]);
    if (!$a) throw new RuntimeException('Onderdeel niet gevonden.');
    if ($interval !== null && is_admin() && $interval >= 0.5) {
        db_run('UPDATE machine_attachments SET service_interval = ? WHERE id = ?', [round($interval, 1), $id]);
    }
    db_run('INSERT INTO machine_logs (id, machine_id, user_id, type, hours, note, attachment_id) VALUES (?,?,?,?,?,?,?)', [uuid(), AVANT_ID, $user['id'], 'service', $a['hours'], mb_substr($note, 0, 500), $id]);
    db_run('UPDATE machine_attachments SET last_service_hours = hours, service_notified_at = NULL WHERE id = ?', [$id]);
    avant_close_service_task('attachment:' . $id);
}

/** Leest de urenteller van een foto via Google Gemini (gratis sleutel). */
function avant_read_meter(string $fullPath, string $mime): ?float
{
    $key = (string) (app_settings()['gemini_api_key'] ?? '');
    if ($key === '') throw new RuntimeException('Er is nog geen AI-sleutel ingesteld.');
    $body = json_encode([
        'contents' => [[ 'parts' => [
            ['text' => 'This photo shows the hour meter (hour counter) of an Avant 530 loader. Read the total operating hours shown, including the decimal (tenths) digit if present. Reply with JSON only: {"hours": number} or {"hours": null} if unreadable.'],
            ['inline_data' => ['mime_type' => $mime, 'data' => base64_encode((string) file_get_contents($fullPath))]],
        ]]],
        'generationConfig' => ['responseMimeType' => 'application/json', 'temperature' => 0],
    ]);
    $headers = "Content-Type: application/json\r\nx-goog-api-key: " . trim($key) . "\r\n";
    $raw = false;
    $status = 0;
    $models = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-flash-latest', 'gemini-2.5-flash-lite', 'gemini-2.0-flash-lite', 'gemini-flash-lite-latest'];
    $sawBusy = false;
    $sawQuota = false;
    $temporary = [404, 429, 500, 502, 503, 504];
    foreach ($models as $i => $model) {
        $url = 'https://generativelanguage.googleapis.com/v1beta/models/' . $model . ':generateContent';
        $ctx = stream_context_create(['http' => ['method' => 'POST', 'header' => $headers, 'content' => $body, 'timeout' => 30, 'ignore_errors' => true]]);
        $http_response_header = [];
        $raw = @file_get_contents($url, false, $ctx);
        $status = 0;
        foreach ($http_response_header ?? [] as $h) if (preg_match('#^HTTP/\S+ (\d{3})#', $h, $m)) $status = (int) $m[1];
        if ($status === 200) break;
        if (in_array($status, [500, 502, 503, 504], true)) $sawBusy = true;
        if ($status === 429) $sawQuota = true;
        if ($status !== 0 && !in_array($status, $temporary, true)) break; // bv. 400/401/403: sleutel of verzoek fout → niet verder proberen
        if ($i < count($models) - 1 && $status !== 404) usleep(300000);
    }
    if ($status !== 200 && $sawBusy) throw new RuntimeException('De Google AI-dienst is momenteel overbelast. Probeer het over een minuut opnieuw of vul de stand zelf in.');
    if ($status !== 200 && $sawQuota) throw new RuntimeException('De gratis AI-limiet is even bereikt. Probeer later of vul de stand zelf in.');
    if ($raw === false || $status === 0) throw new RuntimeException('De AI-dienst is niet bereikbaar. Probeer het opnieuw of vul de stand zelf in.');
    if ($status === 429) throw new RuntimeException('De gratis AI-limiet is even bereikt. Probeer later of vul de stand zelf in.');
    if (in_array($status, [500, 502, 503, 504], true)) throw new RuntimeException('De Google AI-dienst is momenteel overbelast. Probeer het over een minuut opnieuw of vul de stand zelf in.');
    if ($status >= 400) {
        $err = json_decode((string) $raw, true);
        $gmsg = (string) ($err['error']['message'] ?? '');
        throw new RuntimeException('De AI-dienst gaf een fout (code ' . $status . ')' . ($gmsg !== '' ? ': ' . mb_substr($gmsg, 0, 200) : '.'));
    }
    $data = json_decode($raw, true);
    $text = (string) ($data['candidates'][0]['content']['parts'][0]['text'] ?? '');
    $j = json_decode(trim($text), true);
    if (is_array($j) && isset($j['hours']) && is_numeric($j['hours'])) return round((float) $j['hours'], 1);
    if (preg_match('/(\d+(?:[.,]\d)?)/', $text, $m)) return round((float) str_replace(',', '.', $m[1]), 1);
    return null;
}

function has_permission(string $permission, ?string $userId = null): bool
{
    $userId = $userId ?? user_id();
    if (!$userId) {
        return false;
    }
    try {
        ensure_machine_tables();
        return db_one('SELECT 1 FROM user_permissions WHERE user_id = ? AND permission = ?', [$userId, $permission]) !== null;
    } catch (Throwable) {
        return false;
    }
}

function require_permission(string $permission, bool $json = true): array
{
    $user = require_login($json);
    if (!has_permission($permission, $user['id'])) {
        if ($json) {
            json_error('Je hebt geen toegang tot de Avant.', 403);
        }
        http_response_code(403);
        require APP_ROOT . '/pages/not-found.php';
        exit;
    }
    return $user;
}

function set_permission(string $userId, string $permission, bool $on, string $byUserId): void
{
    ensure_machine_tables();
    if ($on) {
        db_run('INSERT IGNORE INTO user_permissions (user_id, permission, granted_by) VALUES (?,?,?)', [$userId, $permission, $byUserId]);
    } else {
        db_run('DELETE FROM user_permissions WHERE user_id = ? AND permission = ?', [$userId, $permission]);
    }
}

function permission_user_ids(string $permission): array
{
    ensure_machine_tables();
    return array_column(db_all('SELECT p.user_id FROM user_permissions p JOIN users u ON u.id = p.user_id WHERE p.permission = ? AND u.deactivated_at IS NULL', [$permission]), 'user_id');
}

function avant_machine(): array
{
    ensure_machine_tables();
    return db_one('SELECT * FROM machines WHERE id = ?', [AVANT_ID]) ?? [];
}

function avant_open_session(): ?array
{
    return db_one('SELECT s.*, u.full_name, u.email FROM machine_sessions s LEFT JOIN users u ON u.id = s.user_id WHERE s.machine_id = ? AND s.ended_at IS NULL ORDER BY s.started_at DESC LIMIT 1', [AVANT_ID]);
}

/** Na elke standwijziging: melding sturen zodra onderhoud bereikt is (één keer per cyclus). */
function avant_check_service(string $actorName): void
{
    $m = avant_machine();
    $due = (float) $m['last_service_hours'] + (float) $m['service_interval'];
    if ((float) $m['hour_meter'] < $due) return;
    avant_create_service_task('machine:' . AVANT_ID, (string) $m['name'], (float) $m['hour_meter']);
    if ($m['service_notified_at'] === null) {
        db_run('UPDATE machines SET service_notified_at = UTC_TIMESTAMP() WHERE id = ?', [AVANT_ID]);
        foreach (permission_user_ids('avant') as $uid) {
            $msg = 'De urenteller staat op ' . number_format((float) $m['hour_meter'], 1, ',', '') . ' u. Het onderhoud van ' . number_format((float) $m['service_interval'], 0) . ' uur is bereikt.';
            notif_add($uid, 'avant', 'Avant: onderhoud nodig', $msg, $actorName);
            avant_send_service_alert($uid, $msg);
        }
    }
}

/* ---------- 1.8.125: onderhoudstaak ---------- */

function ensure_service_task_column(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    try {
        if (!db_one("SHOW COLUMNS FROM tasks LIKE 'service_ref'")) db_run('ALTER TABLE tasks ADD COLUMN service_ref VARCHAR(64) NULL');
    } catch (Throwable) {
    }
}

/** Taakuren voor een hele dag (zelfde regels als terugkerende taken). */
function avant_day_bounds(string $date): array
{
    $set = app_settings();
    $start = local_to_utc($date . ' ' . sprintf('%02d:00', (int) ($set['day_start_hour'] ?? 7)));
    $end = local_to_utc($date . ' ' . sprintf('%02d:00', (int) ($set['day_end_hour'] ?? 17)));
    if ($end <= $start) $end = gmdate('Y-m-d H:i:s', strtotime($start . ' UTC') + 3600);
    return [$start, $end];
}

/** Eén open onderhoudstaak per machine/onderdeel: vandaag, hele dag, prioriteit, alle Avant-gebruikers. */
function avant_create_service_task(string $ref, string $name, float $hours): void
{
    try {
        ensure_task_columns();
        ensure_service_task_column();
        if (db_one("SELECT id FROM tasks WHERE service_ref = ? AND status <> 'done'", [$ref])) return;
        [$start, $end] = avant_day_bounds((new DateTimeImmutable('today', app_timezone()))->format('Y-m-d'));
        $id = uuid();
        $title = '🔧 Onderhoud ' . $name . ' (stand: ' . number_format($hours, 1, ',', '.') . ' u)';
        $desc = 'Automatisch aangemaakt: het onderhoudsinterval is bereikt. Zet deze taak op Voltooid na het onderhoud; de urenteller start dan een nieuwe cyclus.';
        db_run('INSERT INTO tasks (id, title, description, starts_at, ends_at, status, all_day, requires_confirmation, confirmed_at, is_priority, category, service_ref) VALUES (?,?,?,?,?,?,1,0,UTC_TIMESTAMP(),1,?,?)',
            [$id, $title, $desc, $start, $end, 'planned', 'Onderhoud', $ref]);
        $ids = permission_user_ids('avant');
        if ($ids) {
            set_task_assignees($id, $ids);
        }
        // Automatische onderhoudstaak: niemand hoeft te bevestigen.
        db_run('UPDATE task_assignees SET confirmed_at = COALESCE(confirmed_at, UTC_TIMESTAMP()) WHERE task_id = ?', [$id]);
        db_run('UPDATE tasks SET requires_confirmation = 0, confirmed_at = COALESCE(confirmed_at, UTC_TIMESTAMP()) WHERE id = ?', [$id]);
    } catch (Throwable) {
    }
}

/** Open onderhoudstaken van vorige dagen schuiven automatisch door naar vandaag. */
function avant_service_tasks_rollover(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    try {
        ensure_service_task_column();
        $today = (new DateTimeImmutable('today', app_timezone()))->format('Y-m-d');
        [$start, $end] = avant_day_bounds($today);
        $todayUtc = local_to_utc($today . ' 00:00');
        db_run("UPDATE tasks SET starts_at = ?, ends_at = ?, all_day = 1, is_priority = 1 WHERE service_ref IS NOT NULL AND status <> 'done' AND starts_at < ?", [$start, $end, $todayUtc]);
        // 1.9.0: onderhoudstaken zijn altijd automatisch bevestigd.
        db_run("UPDATE task_assignees ta JOIN tasks t ON t.id = ta.task_id SET ta.confirmed_at = UTC_TIMESTAMP() WHERE t.service_ref IS NOT NULL AND ta.confirmed_at IS NULL");
        db_run("UPDATE tasks SET requires_confirmation = 0, confirmed_at = COALESCE(confirmed_at, UTC_TIMESTAMP()) WHERE service_ref IS NOT NULL AND (requires_confirmation = 1 OR confirmed_at IS NULL)");
    } catch (Throwable) {
    }
}

/** Onderhoud geregistreerd op de Avant-pagina: open taak mee afsluiten. */
function avant_close_service_task(string $ref): void
{
    try {
        ensure_service_task_column();
        db_run("UPDATE tasks SET status = 'done' WHERE service_ref = ? AND status <> 'done'", [$ref]);
    } catch (Throwable) {
    }
}

/** Taak voltooid: onderhoud registreren op de huidige stand (nieuwe cyclus). */
function avant_on_task_done(array $task, array $user): void
{
    $ref = (string) ($task['service_ref'] ?? '');
    if ($ref === '' || ($task['status'] ?? '') === 'done') return;
    try {
        if (str_starts_with($ref, 'attachment:')) {
            avant_attachment_service($user, substr($ref, 11), 'Via onderhoudstaak', null);
        } elseif ($ref === 'machine:' . AVANT_ID) {
            avant_service($user, (float) (avant_machine()['hour_meter'] ?? 0), 'Via onderhoudstaak');
        }
    } catch (Throwable) {
    }
}

/** Onderhoudsmelding via de kanalen die de gebruiker koos. */
function avant_send_service_alert(string $uid, string $msg): void
{
    try {
        $u = db_one('SELECT id, email, full_name FROM users WHERE id = ? AND deactivated_at IS NULL', [$uid]);
        if (!$u) return;
        $link = base_url('/?page=avant');
        $err = null;
        if (!empty($u['email']) && user_wants_channel($uid, 'avant', 'email')) {
            send_mail((string) $u['email'], (string) $u['full_name'], 'Avant 530: onderhoud nodig', $msg . "\n\n" . $link, $err, ['recipient_id' => $uid]);
        }
        if (user_wants_channel($uid, 'avant', 'push')) {
            send_push($uid, 'Avant: onderhoud nodig', $msg, ['path' => '/?page=avant'], $err);
        }
        if (user_wants_channel($uid, 'avant', 'telegram') && telegram_configured()) {
            $chat = telegram_user_chat($uid);
            if ($chat !== '') telegram_send($chat, '🔧 <b>Avant 530: onderhoud nodig</b>' . "\n" . tg_escape($msg) . "\n" . $link, $err);
        }
    } catch (Throwable) {
    }
}

function avant_state(): array
{
    $m = avant_machine();
    $s = avant_open_session();
    $hours = (float) $m['hour_meter'];
    $last = (float) $m['last_service_hours'];
    $interval = (float) $m['service_interval'];
    $since = static fn(string $from) => (float) (db_one(
        'SELECT COALESCE(SUM(TIMESTAMPDIFF(SECOND, started_at, ended_at)),0) AS s FROM machine_sessions WHERE machine_id = ? AND ended_at IS NOT NULL AND started_at >= ?',
        [AVANT_ID, $from]
    )['s'] ?? 0) / 3600;
    $sinceMower = static fn(string $from) => (float) (db_one(
        'SELECT COALESCE(SUM(TIMESTAMPDIFF(SECOND, started_at, ended_at)),0) AS s FROM machine_sessions WHERE machine_id = ? AND ended_at IS NOT NULL AND attachment_id IS NOT NULL AND started_at >= ?',
        [AVANT_ID, $from]
    )['s'] ?? 0) / 3600;
    $tz = app_timezone();
    $now = new DateTimeImmutable('now', $tz);
    $weekStart = $now->modify('monday this week')->setTime(0, 0)->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
    $monthStart = $now->modify('first day of this month')->setTime(0, 0)->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
    return [
        'name' => $m['name'],
        'hour_meter' => $hours,
        'service_interval' => $interval,
        'last_service_hours' => $last,
        'next_service_at' => $last + $interval,
        'remaining' => round($last + $interval - $hours, 3),
        'session' => $s ? [
            'id' => $s['id'],
            'user_id' => $s['user_id'],
            'user_name' => $s['full_name'] ?: ($s['email'] ?? 'Onbekend'),
            'started_at' => utc_to_iso($s['started_at']),
            'start_hours' => (float) $s['start_hours'],
            'mine' => $s['user_id'] === user_id(),
        ] : null,
        'week_hours' => round($since($weekStart), 3),
        'month_hours' => round($since($monthStart), 3),
        'week_mower_hours' => round($sinceMower($weekStart), 3),
        'month_mower_hours' => round($sinceMower($monthStart), 3),
        'server_now' => gmdate('c'),
        'is_admin' => is_admin(),
        'ai_enabled' => (string) (app_settings()['gemini_api_key'] ?? '') !== '',
        'session_attachment' => $s['attachment_id'] ?? null,
        'attachments' => array_map(static fn($a) => [
            'id' => $a['id'], 'name' => $a['name'], 'hours' => (float) $a['hours'],
            'service_interval' => (float) $a['service_interval'], 'last_service_hours' => (float) $a['last_service_hours'],
            'remaining' => round((float) $a['last_service_hours'] + (float) $a['service_interval'] - (float) $a['hours'], 3),
        ], avant_attachments()),
    ];
}

function avant_start(array $user, ?string $attachmentId = null): void
{
    $pdo = db();
    $pdo->beginTransaction();
    try {
        $m = db_one('SELECT hour_meter FROM machines WHERE id = ? FOR UPDATE', [AVANT_ID]);
        if (db_one('SELECT id FROM machine_sessions WHERE machine_id = ? AND ended_at IS NULL', [AVANT_ID])) {
            throw new RuntimeException('Er loopt al een sessie op de Avant.');
        }
        if ($attachmentId !== null && !db_one('SELECT id FROM machine_attachments WHERE id = ?', [$attachmentId])) $attachmentId = null;
        db_run('INSERT INTO machine_sessions (id, machine_id, user_id, started_at, start_hours, attachment_id) VALUES (?,?,?,UTC_TIMESTAMP(),?,?)', [uuid(), AVANT_ID, $user['id'], $m['hour_meter'], $attachmentId]);
        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }
}

/** Stopt de open sessie. $endHours = stand op de machine (optioneel; anders berekend). */
function avant_stop(array $user, ?float $endHours, ?string $photo = null): array
{
    $pdo = db();
    $pdo->beginTransaction();
    try {
        db_one('SELECT id FROM machines WHERE id = ? FOR UPDATE', [AVANT_ID]);
        $s = db_one('SELECT *, TIMESTAMPDIFF(SECOND, started_at, UTC_TIMESTAMP()) AS secs FROM machine_sessions WHERE machine_id = ? AND ended_at IS NULL LIMIT 1', [AVANT_ID]);
        if (!$s) {
            throw new RuntimeException('Er loopt geen sessie.');
        }
        if ($s['user_id'] !== $user['id'] && !is_admin()) {
            throw new RuntimeException('Alleen wie de sessie startte (of een beheerder) kan ze stoppen.');
        }
        $calc = round((float) $s['start_hours'] + ((int) $s['secs']) / 3600, 3);
        $end = $endHours !== null ? round($endHours, 3) : $calc;
        if ($end < (float) $s['start_hours']) {
            throw new RuntimeException('De eindstand kan niet lager zijn dan de startstand.');
        }
        db_run('UPDATE machine_sessions SET ended_at = UTC_TIMESTAMP(), end_hours = ?, photo_path = ? WHERE id = ?', [$end, $photo, $s['id']]);
        if (!empty($s['attachment_id'])) {
            db_run('UPDATE machine_attachments SET hours = hours + ? WHERE id = ?', [round($end - (float) $s['start_hours'], 3), $s['attachment_id']]);
        }
        db_run('UPDATE machines SET hour_meter = GREATEST(hour_meter, ?) WHERE id = ?', [$end, AVANT_ID]);
        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }
    $actor = $user['full_name'] ?: (string) $user['email'];
    avant_check_service($actor);
    if (!empty($s['attachment_id'])) avant_check_attachment((string) $s['attachment_id'], $actor);
    return ['end_hours' => $end];
}

function avant_service(array $user, float $hours, string $note, ?string $photo = null): void
{
    $hours = round($hours, 3);
    db_run('INSERT INTO machine_logs (id, machine_id, user_id, type, hours, note, photo_path) VALUES (?,?,?,?,?,?,?)', [uuid(), AVANT_ID, $user['id'], 'service', $hours, mb_substr($note, 0, 500), $photo]);
    db_run('UPDATE machines SET last_service_hours = ?, hour_meter = GREATEST(hour_meter, ?), service_notified_at = NULL WHERE id = ?', [$hours, $hours, AVANT_ID]);
    avant_close_service_task('machine:' . AVANT_ID);
}

function avant_correct(array $user, float $hours, string $note, ?string $photo = null): void
{
    $hours = round($hours, 3);
    $m = avant_machine();
    if ($hours < (float) $m['hour_meter'] && !is_admin()) {
        throw new RuntimeException('Alleen een beheerder kan de stand verlagen.');
    }
    db_run('INSERT INTO machine_logs (id, machine_id, user_id, type, hours, note, photo_path) VALUES (?,?,?,?,?,?,?)', [uuid(), AVANT_ID, $user['id'], 'correction', $hours, mb_substr($note, 0, 500), $photo]);
    db_run('UPDATE machines SET hour_meter = ? WHERE id = ?', [$hours, AVANT_ID]);
    avant_check_service($user['full_name'] ?: (string) $user['email']);
}

function avant_log(): array
{
    $names = [];
    foreach (db_all('SELECT id, full_name, email FROM users') as $u) {
        $names[$u['id']] = $u['full_name'] ?: ($u['email'] ?? 'Onbekend');
    }
    $att = array_column(avant_attachments(), 'name', 'id');
    $sessions = array_map(static fn($s) => [
        'id' => $s['id'],
        'started_at' => utc_to_iso($s['started_at']),
        'ended_at' => utc_to_iso($s['ended_at']),
        'start_hours' => (float) $s['start_hours'],
        'end_hours' => $s['end_hours'] !== null ? (float) $s['end_hours'] : null,
        'user_name' => $names[$s['user_id']] ?? 'Onbekend',
        'attachment' => $s['attachment_id'] ? ($att[$s['attachment_id']] ?? null) : null,
        'photo' => $s['photo_path'] ? '/photo.php?meter=s-' . $s['id'] : null,
    ], db_all('SELECT * FROM machine_sessions WHERE machine_id = ? AND ended_at IS NOT NULL ORDER BY started_at DESC LIMIT 1000', [AVANT_ID]));
    $logs = array_map(static fn($l) => [
        'id' => $l['id'],
        'type' => $l['type'],
        'hours' => (float) $l['hours'],
        'note' => $l['note'],
        'created_at' => utc_to_iso($l['created_at']),
        'user_name' => $names[$l['user_id']] ?? 'Onbekend',
        'attachment' => $l['attachment_id'] ? ($att[$l['attachment_id']] ?? null) : null,
        'photo' => $l['photo_path'] ? '/photo.php?meter=l-' . $l['id'] : null,
    ], db_all('SELECT * FROM machine_logs WHERE machine_id = ? ORDER BY created_at DESC LIMIT 100', [AVANT_ID]));
    return ['sessions' => $sessions, 'logs' => $logs];
}

/** Beheerder verwijdert een afgesloten sessie of een onderhoud/correctie-regel. */
function avant_delete(string $kind, string $id): void
{
    if (!is_admin()) throw new RuntimeException('Alleen een beheerder kan regels verwijderen.');
    if ($kind === 'session') {
        $s = db_one('SELECT * FROM machine_sessions WHERE id = ? AND machine_id = ? AND ended_at IS NOT NULL', [$id, AVANT_ID]);
        if (!$s) throw new RuntimeException('Sessie niet gevonden.');
        if (!empty($s['attachment_id']) && $s['end_hours'] !== null) {
            db_run('UPDATE machine_attachments SET hours = GREATEST(0, hours - ?) WHERE id = ?', [round((float) $s['end_hours'] - (float) $s['start_hours'], 3), $s['attachment_id']]);
        }
        db_run('DELETE FROM machine_sessions WHERE id = ?', [$id]);
    } elseif ($kind === 'log') {
        if (!db_one('SELECT id FROM machine_logs WHERE id = ? AND machine_id = ?', [$id, AVANT_ID])) throw new RuntimeException('Regel niet gevonden.');
        db_run('DELETE FROM machine_logs WHERE id = ?', [$id]);
    } else {
        throw new RuntimeException('Ongeldig type.');
    }
}
