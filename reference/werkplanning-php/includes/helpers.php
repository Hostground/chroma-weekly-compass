<?php
declare(strict_types=1);

function config(string $path, mixed $default = null): mixed
{
    $value = $GLOBALS['config'] ?? [];
    foreach (explode('.', $path) as $segment) {
        if (!is_array($value) || !array_key_exists($segment, $value)) {
            return $default;
        }
        $value = $value[$segment];
    }
    return $value;
}

function uuid(): string
{
    $data = random_bytes(16);
    $data[6] = chr((ord($data[6]) & 0x0f) | 0x40);
    $data[8] = chr((ord($data[8]) & 0x3f) | 0x80);
    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($data), 4));
}

function e(?string $value): string
{
    return htmlspecialchars((string) $value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function base_url(string $path = ''): string
{
    $base = rtrim((string) config('base_url', ''), '/');
    if ($base === '') {
        $scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
        $base = $scheme . '://' . ($_SERVER['HTTP_HOST'] ?? 'localhost');
    }
    return $base . $path;
}

function json_out(mixed $data, int $status = 200): never
{
    $GLOBALS['activity_response'] = $data;
    while (ob_get_level() > 0) { ob_end_clean(); }
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function json_error(string $message, int $status = 400): never
{
    json_out(['error' => $message], $status);
}

function json_input(): array
{
    static $input = null;
    if ($input !== null) return $input;
    $raw = file_get_contents('php://input') ?: '';
    $data = json_decode($raw, true);
    return $input = is_array($data) ? $data : [];
}

function redirect(string $path): never
{
    header('Location: ' . $path);
    exit;
}

/** App-tijdzone uit de instellingen. */
function app_timezone(): DateTimeZone
{
    static $tz = null;
    if ($tz === null) {
        $name = (string) (app_settings()['timezone'] ?? config('timezone', 'Europe/Brussels'));
        try {
            $tz = new DateTimeZone($name);
        } catch (Throwable) {
            $tz = new DateTimeZone('Europe/Brussels');
        }
    }
    return $tz;
}

/** Lokale invoer (YYYY-MM-DDTHH:MM) naar UTC voor de database. */
function local_to_utc(string $value): string
{
    $dt = new DateTimeImmutable($value, app_timezone());
    return $dt->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
}

/** Database-UTC naar ISO 8601 met tijdzone, voor de browser. */
function utc_to_iso(?string $value): ?string
{
    if ($value === null || $value === '') {
        return null;
    }
    return (new DateTimeImmutable($value, new DateTimeZone('UTC')))
        ->setTimezone(app_timezone())
        ->format(DateTimeInterface::ATOM);
}

function utc_to_local(?string $value): ?DateTimeImmutable
{
    if ($value === null || $value === '') {
        return null;
    }
    return (new DateTimeImmutable($value, new DateTimeZone('UTC')))->setTimezone(app_timezone());
}

const NL_DAYS = ['maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag', 'zondag'];
const NL_MONTHS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];

function nl_date(?string $utc): string
{
    $d = utc_to_local($utc);
    if (!$d) {
        return '';
    }
    return NL_DAYS[(int) $d->format('N') - 1] . ' ' . (int) $d->format('j') . ' ' . NL_MONTHS[(int) $d->format('n') - 1];
}

function nl_time(?string $utc): string
{
    $d = utc_to_local($utc);
    return $d ? $d->format('H:i') : '';
}

/** Kolom tasks.all_day (taak zonder vast tijdstip) automatisch toevoegen. */
function ensure_task_columns(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    try {
        if (!db_one("SHOW COLUMNS FROM tasks LIKE 'all_day'")) {
            db_run('ALTER TABLE tasks ADD COLUMN all_day TINYINT(1) NOT NULL DEFAULT 0 AFTER ends_at');
        }
        if (!db_one("SHOW COLUMNS FROM tasks LIKE 'requires_confirmation'")) {
            db_run('ALTER TABLE tasks ADD COLUMN requires_confirmation TINYINT(1) NOT NULL DEFAULT 0 AFTER all_day');
            // 1.8.5: lopende taken die nog op bevestiging wachten blijven dat doen.
            db_run('UPDATE tasks SET requires_confirmation = 1 WHERE confirmed_at IS NULL');
        }
        // 1.8.34: prioriteit markeren op de dag zelf.
        if (!db_one("SHOW COLUMNS FROM tasks LIKE 'is_priority'")) {
            db_run('ALTER TABLE tasks ADD COLUMN is_priority TINYINT(1) NOT NULL DEFAULT 0');
        }
        // 1.8.107: categorie per taak (Paarden & Stallen, Tuin & Maaien, ...).
        if (!db_one("SHOW COLUMNS FROM tasks LIKE 'category'")) {
            db_run('ALTER TABLE tasks ADD COLUMN category VARCHAR(100) NULL');
        }
        // 1.8.120: optionele extra kaartpunten met notitie (JSON).
        if (!db_one("SHOW COLUMNS FROM tasks LIKE 'map_points'")) {
            db_run('ALTER TABLE tasks ADD COLUMN map_points TEXT NULL');
        }
        if (!db_one("SHOW COLUMNS FROM todo_items LIKE 'is_priority'")) {
            db_run('ALTER TABLE todo_items ADD COLUMN is_priority TINYINT(1) NOT NULL DEFAULT 0');
        }
    } catch (Throwable) {
    }
}

/** 1.8.120: kaartpunten opschonen. Geeft null terug bij hoogstens 1 punt zonder notitie. */
function clean_map_points($raw): ?string
{
    if (!is_array($raw)) return null;
    $out = [];
    foreach (array_slice($raw, 0, 20) as $p) {
        if (!is_array($p) || !is_numeric($p['lat'] ?? null) || !is_numeric($p['lng'] ?? null)) continue;
        $lat = (float) $p['lat']; $lng = (float) $p['lng'];
        if ($lat < -90 || $lat > 90 || $lng < -180 || $lng > 180) continue;
        $note = mb_substr(trim((string) ($p['note'] ?? '')), 0, 200);
        $out[] = ['lat' => round($lat, 7), 'lng' => round($lng, 7), 'note' => $note];
    }
    if (!$out || (count($out) === 1 && $out[0]['note'] === '')) return null;
    return json_encode($out, JSON_UNESCAPED_UNICODE);
}

function map_points_out($json): array
{
    $d = $json ? json_decode((string) $json, true) : null;
    return is_array($d) ? $d : [];
}

/** Taak zonder vast tijdstip: vlag gezet, of oude taak die exact de werkdag beslaat. */
function task_is_all_day(array $t): bool
{
    if (!empty($t['all_day'])) return true;
    $s = utc_to_local($t['starts_at'] ?? null);
    $e = utc_to_local($t['ends_at'] ?? null);
    if (!$s || !$e) return false;
    // Legacy: stored as UTC 00:00–23:00 (shows 01:00–00:00 / 02:00–01:00 locally) or a full local day.
    $su = new DateTime((string) $t['starts_at'], new DateTimeZone('UTC'));
    $eu = new DateTime((string) $t['ends_at'], new DateTimeZone('UTC'));
    if ($su->format('H:i') === '00:00' && in_array($eu->format('H:i'), ['23:00', '23:59', '00:00'], true)
        && ($eu->getTimestamp() - $su->getTimestamp()) >= 23 * 3600 && ($eu->getTimestamp() - $su->getTimestamp()) <= 24 * 3600) return true;
    if ($s->format('H:i') === '00:00' && in_array($e->format('H:i'), ['23:59', '00:00'], true)
        && ($e->getTimestamp() - $s->getTimestamp()) >= 23 * 3600) return true;
    $set = app_settings();
    $ds = sprintf('%02d:00', (int) ($set['day_start_hour'] ?? 7));
    $de = sprintf('%02d:00', (int) ($set['day_end_hour'] ?? 19));
    return $s->format('Y-m-d') === $e->format('Y-m-d') && $s->format('H:i') === $ds && $e->format('H:i') === $de;
}

function csrf_token(): string
{
    if (empty($_SESSION['csrf'])) {
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['csrf'];
}

function csrf_check(?string $token): bool
{
    return is_string($token) && !empty($_SESSION['csrf']) && hash_equals($_SESSION['csrf'], $token);
}

function require_csrf(): void
{
    // App-verzoeken hebben geen cookie of sessie, dus geen CSRF-risico.
    if (function_exists('app_is_request') && app_is_request()) {
        return;
    }
    $token = $_POST['csrf'] ?? ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? null);
    if (!csrf_check(is_string($token) ? $token : null)) {
        json_error('Beveiligingscontrole mislukt. Herlaad de pagina.', 419);
    }
}

const STATUS_LABEL = [
    'planned' => 'Gepland',
    'in_progress' => 'Bezig',
    'done' => 'Afgerond',
];

const ROLE_LABEL = [
    'admin' => 'Beheerder',
    'planner' => 'Planner',
    'staff' => 'Medewerker',
];

/**
 * 1.8.5: zet de bevestigingsmodus van een taak. Zonder bevestiging wordt de taak
 * (en elke medewerker) meteen als bevestigd gemarkeerd, zoals bij terugkerende taken.
 */
function apply_task_confirmation_mode(string $taskId, bool $required, string $byUserId, ?bool $wasRequired = null): void
{
    ensure_task_columns();
    ensure_assignee_tables();
    db_run('UPDATE tasks SET requires_confirmation = ? WHERE id = ?', [$required ? 1 : 0, $taskId]);
    if (!$required) {
        db_run('UPDATE tasks SET confirmed_at = COALESCE(confirmed_at, UTC_TIMESTAMP()), confirmed_by = COALESCE(confirmed_by, ?) WHERE id = ?', [$byUserId, $taskId]);
        db_run('UPDATE task_assignees SET confirmed_at = COALESCE(confirmed_at, UTC_TIMESTAMP()) WHERE task_id = ?', [$taskId]);
    } elseif ($wasRequired === false) {
        db_run('UPDATE tasks SET confirmed_at = NULL, confirmed_by = NULL WHERE id = ?', [$taskId]);
        db_run('UPDATE task_assignees SET confirmed_at = NULL WHERE task_id = ?', [$taskId]);
    }
}

/* ---------- Live sync (lichte heartbeat) ---------- */
function change_file(): string
{
    return APP_ROOT . '/storage/changes.json';
}

function get_change(): string
{
    $raw = @file_get_contents(change_file());
    $d = $raw ? json_decode($raw, true) : null;
    return is_array($d) && isset($d['v']) ? (string) $d['v'] : '0';
}

/** Markeert dat er iets gewijzigd is; open schermen verversen dan vanzelf. */
function bump_change(): void
{
    try {
        $dir = dirname(change_file());
        if (!is_dir($dir)) { @mkdir($dir, 0775, true); }
        $tmp = change_file() . '.' . getmypid() . '.tmp';
        $v = sprintf('%.4f', microtime(true));
        if (@file_put_contents($tmp, json_encode(['v' => $v])) !== false) {
            @rename($tmp, change_file());
        }
    } catch (Throwable) {
    }
}
