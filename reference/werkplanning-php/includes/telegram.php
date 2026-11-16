<?php
declare(strict_types=1);

/**
 * Telegram-koppeling: berichten via een eigen Telegram-bot (gratis).
 * - Groepschat (planners): nieuwe meldingen en bevestigingen.
 * - Persoonlijke chat per medewerker: herinneringen.
 */

function ensure_telegram_columns(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    $add = static function (string $table, string $column, string $def): void {
        try {
            $cols = array_column(db_all("SHOW COLUMNS FROM {$table}"), 'Field');
            if (!in_array($column, $cols, true)) {
                db_run("ALTER TABLE {$table} ADD COLUMN {$column} {$def}");
            }
        } catch (Throwable) {
        }
    };
    $add('app_settings', 'telegram_bot_token', 'VARCHAR(255) NULL');
    $add('app_settings', 'telegram_group_chat_id', 'VARCHAR(64) NULL');
    $add('app_settings', 'telegram_notify_reports', 'TINYINT(1) NOT NULL DEFAULT 1');
    $add('app_settings', 'telegram_notify_confirms', 'TINYINT(1) NOT NULL DEFAULT 1');
    $add('users', 'telegram_chat_id', 'VARCHAR(64) NULL');
    $add('app_settings', 'telegram_bot_username', 'VARCHAR(64) NULL');
    $add('app_settings', 'telegram_bot_username_for', 'VARCHAR(32) NULL');
    try {
        $cols = array_column(db_all('SHOW COLUMNS FROM task_reminders'), 'Type', 'Field');
        if (isset($cols['channel']) && !str_contains((string) $cols['channel'], 'telegram')) {
            db_run("ALTER TABLE task_reminders MODIFY channel VARCHAR(16) NOT NULL DEFAULT 'email'");
        }
    } catch (Throwable) {
    }
}

function telegram_settings(): array
{
    ensure_telegram_columns();
    $row = [];
    try {
        $row = db_one('SELECT telegram_bot_token, telegram_group_chat_id, telegram_notify_reports, telegram_notify_confirms FROM app_settings WHERE id = 1') ?? [];
    } catch (Throwable) {
    }
    return [
        'bot_token' => trim((string) ($row['telegram_bot_token'] ?? '')),
        'group_chat_id' => trim((string) ($row['telegram_group_chat_id'] ?? '')),
        'notify_reports' => (bool) ($row['telegram_notify_reports'] ?? true),
        'notify_confirms' => (bool) ($row['telegram_notify_confirms'] ?? true),
    ];
}

function telegram_configured(): bool
{
    return telegram_settings()['bot_token'] !== '';
}

function tg_escape(string $s): string
{
    return htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

/** Stuurt een HTML-bericht naar een chat. Geeft true terug bij succes. */
function telegram_send(string $chatId, string $html, ?string &$error = null, bool $log = true): bool
{
    $ok = telegram_send_raw($chatId, $html, $error);
    if ($log) {
        telegram_log($chatId, $html, $ok, $error);
    }
    return $ok;
}

/** Schrijft een Telegram-bericht naar het verzendlogboek (Verzonden berichten). */
function telegram_log(string $chatId, string $html, bool $ok, ?string $error): void
{
    try {
        if (!function_exists('delivery_insert')) return;
        $chatId = trim($chatId);
        $name = 'Telegram-chat';
        $uid = null;
        if ($chatId !== '' && $chatId === telegram_settings()['group_chat_id']) {
            $name = 'Groepschat';
        } elseif ($chatId !== '') {
            $u = db_one('SELECT id, full_name FROM users WHERE telegram_chat_id = ? LIMIT 1', [$chatId]);
            if ($u) { $name = (string) $u['full_name']; $uid = (string) $u['id']; }
        }
        $plain = trim(html_entity_decode(strip_tags(str_replace(['<br>', '<br/>', '<br />'], "\n", $html)), ENT_QUOTES, 'UTF-8'));
        $first = trim((string) strtok($plain, "\n"));
        delivery_insert([
            'channel' => 'telegram',
            'status' => $ok ? 'sent' : 'failed',
            'recipient_id' => $uid,
            'recipient_name' => $name,
            'subject' => $first !== '' ? $first : 'Telegram-bericht',
            'body' => $html,
            'payload' => json_encode(['chat_id' => $chatId]),
            'error' => $ok ? null : $error,
        ]);
    } catch (Throwable) {
    }
}

function telegram_send_raw(string $chatId, string $html, ?string &$error = null): bool
{
    $token = telegram_settings()['bot_token'];
    if ($token === '') { $error = 'Telegram is niet ingesteld.'; return false; }
    if (trim($chatId) === '') { $error = 'Geen Telegram-chat-ID bekend.'; return false; }
    $payload = json_encode([
        'chat_id' => trim($chatId),
        'text' => $html,
        'parse_mode' => 'HTML',
        'disable_web_page_preview' => true,
    ]);
    $url = 'https://api.telegram.org/bot' . $token . '/sendMessage';
    $resp = false;
    $code = 0;
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $payload,
            CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 10,
        ]);
        $resp = curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        if ($resp === false) $error = 'Verbinding mislukt: ' . curl_error($ch);
    } else {
        $ctx = stream_context_create(['http' => [
            'method' => 'POST', 'header' => "Content-Type: application/json\r\n",
            'content' => $payload, 'timeout' => 10, 'ignore_errors' => true,
        ]]);
        $resp = @file_get_contents($url, false, $ctx);
        if ($resp === false) $error = 'Verbinding met Telegram mislukt.';
    }
    if ($resp === false) return false;
    $data = json_decode((string) $resp, true);
    if (!is_array($data) || empty($data['ok'])) {
        $error = 'Telegram: ' . (is_array($data) ? (string) ($data['description'] ?? 'fout ' . $code) : 'ongeldig antwoord');
        return false;
    }
    return true;
}

function telegram_send_group(string $html, ?string &$error = null): bool
{
    $s = telegram_settings();
    if ($s['bot_token'] === '' || $s['group_chat_id'] === '') { $error = 'Geen groepschat ingesteld.'; return false; }
    return telegram_send($s['group_chat_id'], $html, $error);
}

function telegram_user_chat(string $userId): string
{
    ensure_telegram_columns();
    try {
        return trim((string) (db_one('SELECT telegram_chat_id FROM users WHERE id = ?', [$userId])['telegram_chat_id'] ?? ''));
    } catch (Throwable) {
        return '';
    }
}

function telegram_notify_report(string $actor, string $title, string $description): void
{
    try {
        $s = telegram_settings();
        if ($s['bot_token'] === '') return;
        $msg = "🔔 <b>Nieuwe melding</b> van " . tg_escape($actor) . "\n<b>" . tg_escape($title) . "</b>";
        if (trim($description) !== '') $msg .= "\n" . tg_escape($description);
        $msg .= "\n\n" . tg_escape(base_url('/?page=planning'));
        $line = '<b>' . tg_escape($title) . '</b> – ' . tg_escape($actor);
        if (trim($description) !== '') $line .= "\n" . tg_escape(mb_substr($description, 0, 300));
        telegram_group_event('report', $line);
        telegram_send_personal('tg_reports', $msg);
    } catch (Throwable) {
    }
}

/** @param array<int,array> $tasks */
function telegram_notify_confirms(string $confirmer, array $tasks): void
{
    try {
        $s = telegram_settings();
        if ($s['bot_token'] === '' || !$tasks) return;
        $msg = '✅ <b>' . tg_escape($confirmer) . '</b> bevestigde ' . (count($tasks) === 1 ? 'een taak' : count($tasks) . ' taken') . ':';
        foreach ($tasks as $t) {
            $msg .= "\n• " . tg_escape((string) $t['title']) . ' – ' . tg_escape(nl_date($t['starts_at']) . (task_is_all_day($t) ? '' : ' ' . nl_time($t['starts_at'])));
        }
        // Groepschat: per bevestiging via telegram_group_event('confirm') in api.php.
        telegram_send_personal('tg_confirms', $msg);
    } catch (Throwable) {
    }
}

/** Persoonlijke kopie naar planners die dit in "Mijn account" aanzetten. */
function telegram_send_personal(string $pref, string $msg): void
{
    try {
        foreach (db_all("SELECT DISTINCT u.id, u.telegram_chat_id FROM users u JOIN user_roles r ON r.user_id = u.id WHERE r.role IN ('admin','planner') AND u.deactivated_at IS NULL AND u.telegram_chat_id IS NOT NULL AND u.telegram_chat_id <> ''") as $u) {
            if (user_wants((string) $u['id'], $pref)) {
                $err = null;
                telegram_send((string) $u['telegram_chat_id'], $msg, $err);
            }
        }
    } catch (Throwable) {
    }
}

function telegram_reminder_text(array $task, array $assignee): string
{
    $msg = '⏰ <b>Herinnering</b>' . "\nHallo " . tg_escape((string) $assignee['full_name']) . ',';
    $msg .= "\n<b>" . tg_escape((string) $task['title']) . '</b> staat gepland op ' . tg_escape(nl_date($task['starts_at'])) . (task_is_all_day($task) ? '' : ' om ' . tg_escape(nl_time($task['starts_at']))) . '.';
    if (!empty($task['address'])) $msg .= "\n📍 " . tg_escape((string) $task['address']);
    $link = confirm_link((string) $task['id'], (string) $assignee['id']);
    if ($link) $msg .= "\n\nBevestig met één klik:\n" . tg_escape($link);
    return $msg;
}

/** Leest recente updates van de bot en geeft de gevonden chats terug (groepen eerst). */
function telegram_detect_chats(string $token, ?string &$error = null): ?array
{
    $url = 'https://api.telegram.org/bot' . $token . '/getUpdates?allowed_updates=' . urlencode('["message","my_chat_member","channel_post"]');
    $resp = false;
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 10]);
        $resp = curl_exec($ch);
        if ($resp === false) $error = 'Verbinding mislukt: ' . curl_error($ch);
    } else {
        $resp = @file_get_contents($url, false, stream_context_create(['http' => ['timeout' => 10, 'ignore_errors' => true]]));
    }
    if ($resp === false) return null;
    $data = json_decode((string) $resp, true);
    if (!is_array($data) || empty($data['ok'])) {
        $desc = is_array($data) ? (string) ($data['description'] ?? '') : '';
        if (stripos($desc, 'webhook') !== false) { $error = 'Er staat een webhook actief op deze bot; detecteren is dan niet mogelijk.'; }
        elseif (stripos($desc, 'unauthorized') !== false) { $error = 'De bot-token is ongeldig.'; }
        else { $error = 'Telegram: ' . ($desc ?: 'ongeldig antwoord'); }
        return null;
    }
    $chats = [];
    foreach ((array) $data['result'] as $u) {
        foreach (['message', 'edited_message', 'channel_post', 'my_chat_member'] as $k) {
            $c = $u[$k]['chat'] ?? null;
            if (!is_array($c) || !isset($c['id'])) continue;
            $id = (string) $c['id'];
            $type = (string) ($c['type'] ?? '');
            $name = (string) ($c['title'] ?? trim(($c['first_name'] ?? '') . ' ' . ($c['last_name'] ?? '')));
            if ($name === '' && !empty($c['username'])) $name = '@' . $c['username'];
            $chats[$id] = ['id' => $id, 'type' => $type, 'name' => $name ?: $id];
        }
    }
    $list = array_values($chats);
    usort($list, static fn($a, $b) => ($a['type'] === 'private') <=> ($b['type'] === 'private'));
    return $list;
}

/* ---------- 1-klik persoonlijke koppeling (deep link) ---------- */

/** Roept een Telegram-methode aan met de opgeslagen token (GET). */
function telegram_api(string $method, array $params = [], ?string &$error = null): ?array
{
    $token = telegram_settings()['bot_token'];
    if ($token === '') { $error = 'Telegram is niet ingesteld.'; return null; }
    $url = 'https://api.telegram.org/bot' . $token . '/' . $method . ($params ? '?' . http_build_query($params) : '');
    $resp = false;
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 10]);
        $resp = curl_exec($ch);
    } else {
        $resp = @file_get_contents($url, false, stream_context_create(['http' => ['timeout' => 10, 'ignore_errors' => true]]));
    }
    if ($resp === false) { $error = 'Verbinding met Telegram mislukt.'; return null; }
    $data = json_decode((string) $resp, true);
    if (!is_array($data) || empty($data['ok'])) {
        $desc = is_array($data) ? (string) ($data['description'] ?? '') : '';
        $error = stripos($desc, 'webhook') !== false
            ? 'Er staat een webhook actief op deze bot; automatisch koppelen is dan niet mogelijk.'
            : 'Telegram: ' . ($desc ?: 'ongeldig antwoord');
        return null;
    }
    return $data;
}

/** Gebruikersnaam van de bot (via getMe, bewaard in app_settings). */
function telegram_bot_username(): string
{
    ensure_telegram_columns();
    $s = telegram_settings();
    if ($s['bot_token'] === '') return '';
    try {
        $row = db_one('SELECT telegram_bot_username, telegram_bot_username_for FROM app_settings WHERE id = 1') ?? [];
        $for = substr(hash('sha256', $s['bot_token']), 0, 16);
        if (!empty($row['telegram_bot_username']) && ($row['telegram_bot_username_for'] ?? '') === $for) {
            return (string) $row['telegram_bot_username'];
        }
        $me = telegram_api('getMe');
        $name = (string) ($me['result']['username'] ?? '');
        if ($name !== '') db_run('UPDATE app_settings SET telegram_bot_username = ?, telegram_bot_username_for = ? WHERE id = 1', [$name, $for]);
        return $name;
    } catch (Throwable) {
        return '';
    }
}

/** Vaste, niet te raden koppelcode per gebruiker (afgeleid van de bot-token). */
function telegram_link_code(string $userId): string
{
    $secret = telegram_settings()['bot_token'];
    return 'k' . substr(hash_hmac('sha256', 'link:' . $userId, $secret), 0, 20);
}

function telegram_link_url(string $userId): string
{
    $bot = telegram_bot_username();
    return $bot === '' ? '' : 'https://t.me/' . rawurlencode($bot) . '?start=' . telegram_link_code($userId);
}

/** Zoekt in recente berichten naar "/start <code>" en geeft het chat-ID terug. */
function telegram_find_link_chat(string $userId, ?string &$error = null): ?string
{
    $data = telegram_api('getUpdates', ['allowed_updates' => '["message"]'], $error);
    if ($data === null) return null;
    $code = telegram_link_code($userId);
    $found = null;
    foreach ((array) $data['result'] as $u) {
        $m = $u['message'] ?? null;
        if (!is_array($m) || (($m['chat']['type'] ?? '') !== 'private')) continue;
        $text = trim((string) ($m['text'] ?? ''));
        if (preg_match('~^/start\s+(\S+)~', $text, $mm) && hash_equals($code, $mm[1])) {
            $found = (string) $m['chat']['id'];
        }
    }
    return $found;
}

/* ---------- Groepsmeldingen: per type aan/uit en direct of via wachtrij ---------- */

const TG_GROUP_EVENTS = [
    'priority' => ['icon' => '🚨', 'label' => 'Prioriteit vandaag', 'on' => true, 'mode' => 'direct'],
    'todo' => ['icon' => '📌', 'label' => 'Extra losse taken toegevoegd', 'on' => true, 'mode' => 'direct'],
    'task_new' => ['icon' => '📋', 'label' => 'Nieuwe taak ingepland', 'on' => false, 'mode' => 'queue'],
    'confirm' => ['icon' => '✅', 'label' => 'Bevestigde taken', 'on' => true, 'mode' => 'queue'],
    'done' => ['icon' => '🏁', 'label' => 'Afgeronde taken', 'on' => false, 'mode' => 'queue'],
    'report' => ['icon' => '🔔', 'label' => 'Nieuwe meldingen', 'on' => true, 'mode' => 'direct'],
    'feedback' => ['icon' => '💡', 'label' => 'Gemelde problemen & ideeën', 'on' => true, 'mode' => 'direct'],
];

function ensure_telegram_group_tables(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    ensure_telegram_columns();
    try {
        $cols = array_column(db_all('SHOW COLUMNS FROM app_settings'), 'Field');
        if (!in_array('telegram_group_events', $cols, true)) db_run('ALTER TABLE app_settings ADD COLUMN telegram_group_events TEXT NULL');
    } catch (Throwable) {
    }
    try {
        db_run("CREATE TABLE IF NOT EXISTS telegram_group_queue (
  id CHAR(36) NOT NULL PRIMARY KEY,
  kind VARCHAR(32) NOT NULL,
  line TEXT NOT NULL,
  created_at DATETIME NOT NULL,
  KEY telegram_group_queue_kind_idx (kind, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } catch (Throwable) {
    }
}

/** @return array{events: array<string,array{on:bool,mode:string}>, delay:int} */
function telegram_group_config(): array
{
    ensure_telegram_group_tables();
    $raw = [];
    try {
        $raw = json_decode((string) (db_one('SELECT telegram_group_events FROM app_settings WHERE id = 1')['telegram_group_events'] ?? ''), true) ?: [];
    } catch (Throwable) {
    }
    $s = telegram_settings();
    $events = [];
    foreach (TG_GROUP_EVENTS as $k => $d) {
        $on = $d['on'];
        if ($k === 'report') $on = $s['notify_reports'];
        if ($k === 'confirm') $on = $s['notify_confirms'];
        $r = is_array($raw['events'][$k] ?? null) ? $raw['events'][$k] : [];
        $events[$k] = [
            'on' => array_key_exists('on', $r) ? (bool) $r['on'] : $on,
            'mode' => in_array($r['mode'] ?? '', ['direct', 'queue'], true) ? $r['mode'] : $d['mode'],
        ];
    }
    $delay = (int) ($raw['delay'] ?? 15);
    return ['events' => $events, 'delay' => max(1, min(240, $delay))];
}

function telegram_group_config_save(array $in): void
{
    ensure_telegram_group_tables();
    $events = [];
    foreach (TG_GROUP_EVENTS as $k => $d) {
        $r = is_array($in['events'][$k] ?? null) ? $in['events'][$k] : [];
        $events[$k] = ['on' => !empty($r['on']), 'mode' => ($r['mode'] ?? '') === 'direct' ? 'direct' : 'queue'];
    }
    $delay = max(1, min(240, (int) ($in['delay'] ?? 15)));
    db_run('UPDATE app_settings SET telegram_group_events = ?, telegram_notify_reports = ?, telegram_notify_confirms = ? WHERE id = 1', [
        json_encode(['events' => $events, 'delay' => $delay]),
        $events['report']['on'] ? 1 : 0,
        $events['confirm']['on'] ? 1 : 0,
    ]);
}

/** Korte regel voor een taak: titel – datum (en uur als er een tijd is). */
function telegram_task_line(array $task, string $suffix = ''): string
{
    $when = nl_date((string) $task['starts_at']);
    $allDay = function_exists('task_is_all_day') ? task_is_all_day($task) : !empty($task['all_day']);
    if (!$allDay) $when .= ' ' . nl_time((string) $task['starts_at']);
    return '• ' . tg_escape((string) $task['title']) . ' – ' . tg_escape($when) . ($suffix !== '' ? ' (' . tg_escape($suffix) . ')' : '');
}

/** Meldt een gebeurtenis aan de groep: direct of via de wachtrij, volgens de instellingen. $line is al HTML-veilig. */
function telegram_group_event(string $kind, string $line): void
{
    try {
        if (!isset(TG_GROUP_EVENTS[$kind])) return;
        $s = telegram_settings();
        if ($s['bot_token'] === '' || $s['group_chat_id'] === '') return;
        $cfg = telegram_group_config()['events'][$kind];
        if (!$cfg['on']) return;
        if ($cfg['mode'] === 'direct') {
            $d = TG_GROUP_EVENTS[$kind];
            $err = null;
            telegram_send_group($d['icon'] . ' <b>' . tg_escape($d['label']) . "</b>\n" . $line, $err);
            return;
        }
        db_run('INSERT INTO telegram_group_queue (id, kind, line, created_at) VALUES (?,?,?,UTC_TIMESTAMP())', [uuid(), $kind, $line]);
    } catch (Throwable) {
    }
}

/** Verstuurt gebundelde groepsmeldingen waarvan de wachttijd verstreken is. Geeft het aantal berichten terug. */
function telegram_group_process_due(): int
{
    $sent = 0;
    try {
        ensure_telegram_group_tables();
        $cfg = telegram_group_config();
        $kinds = db_all('SELECT kind FROM telegram_group_queue GROUP BY kind HAVING MIN(created_at) <= UTC_TIMESTAMP() - INTERVAL ' . (int) $cfg['delay'] . ' MINUTE');
        foreach ($kinds as $k) {
            $kind = (string) $k['kind'];
            $rows = db_all('SELECT id, line FROM telegram_group_queue WHERE kind = ? ORDER BY created_at ASC', [$kind]);
            if (!$rows) continue;
            db_run('DELETE FROM telegram_group_queue WHERE id IN (' . implode(',', array_fill(0, count($rows), '?')) . ')', array_column($rows, 'id'));
            $d = TG_GROUP_EVENTS[$kind] ?? null;
            if (!$d || !($cfg['events'][$kind]['on'] ?? false)) continue;
            $msg = $d['icon'] . ' <b>' . tg_escape($d['label']) . '</b> (' . count($rows) . ")\n" . implode("\n", array_column($rows, 'line'));
            $err = null;
            if (telegram_send_group($msg, $err)) $sent++;
        }
    } catch (Throwable) {
    }
    return $sent;
}
