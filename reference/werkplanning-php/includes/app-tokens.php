<?php
declare(strict_types=1);

// 1.10.36: de Android-app meldt zich aan met een eigen toegangssleutel in een header.
// Er wordt geen cookie of sessie gebruikt, daarom is voor deze verzoeken geen CSRF-token nodig.

const APP_TOKEN_MAX_PER_USER = 10;

/** Sleutel uit de headers halen; alleen een geldige vorm (64 hex-tekens) telt. */
function app_token_from_server(array $server): ?string
{
    $raw = trim((string) ($server['HTTP_X_APP_TOKEN'] ?? ''));
    if ($raw === '') {
        $auth = (string) ($server['HTTP_AUTHORIZATION'] ?? ($server['REDIRECT_HTTP_AUTHORIZATION'] ?? ''));
        if (stripos($auth, 'Bearer ') === 0) {
            $raw = trim(substr($auth, 7));
        }
    }
    return preg_match('/^[a-f0-9]{64}$/', $raw) === 1 ? $raw : null;
}

/** Komt dit verzoek van de app (of is het de voorafgaande controle van de browser daarvoor)? */
function app_is_app_request(array $server): bool
{
    if (trim((string) ($server['HTTP_X_APP_CLIENT'] ?? '')) !== '') {
        return true;
    }
    if (($server['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
        return stripos((string) ($server['HTTP_ACCESS_CONTROL_REQUEST_HEADERS'] ?? ''), 'x-app-client') !== false;
    }
    return false;
}

function app_token_hash(string $token): string
{
    return hash('sha256', $token);
}

function ensure_app_token_table(): void
{
    static $done = false;
    if ($done) {
        return;
    }
    $done = true;
    db_run(
        'CREATE TABLE IF NOT EXISTS app_tokens (
            id CHAR(36) NOT NULL PRIMARY KEY,
            user_id CHAR(36) NOT NULL,
            token_hash CHAR(64) NOT NULL,
            device VARCHAR(120) NULL,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            last_used_at DATETIME NULL,
            UNIQUE KEY uq_app_token (token_hash),
            KEY idx_app_token_user (user_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
    );
}

/**
 * Start van een app-verzoek. Geeft true terug als het verzoek van de app komt;
 * dan wordt er geen sessie gestart en tellen cookies niet mee.
 */
function app_request_begin(): bool
{
    if (!app_is_app_request($_SERVER)) {
        return false;
    }
    header('Access-Control-Allow-Origin: *');
    header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type, X-App-Token, X-App-Client');
    header('Access-Control-Max-Age: 86400');
    header('Cache-Control: no-store');
    if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
        http_response_code(204);
        exit;
    }
    $_COOKIE = [];
    $_SESSION = [];
    $GLOBALS['app_request'] = true;
    $token = app_token_from_server($_SERVER);
    if ($token !== null) {
        try {
            ensure_app_token_table();
            $row = db_one('SELECT id, user_id, last_used_at FROM app_tokens WHERE token_hash = ?', [app_token_hash($token)]);
            if ($row) {
                $_SESSION['user_id'] = (string) $row['user_id'];
                $GLOBALS['app_token_id'] = (string) $row['id'];
                $last = $row['last_used_at'] ? strtotime((string) $row['last_used_at'] . ' UTC') : 0;
                if (time() - (int) $last > 3600) {
                    db_run('UPDATE app_tokens SET last_used_at = UTC_TIMESTAMP() WHERE id = ?', [$row['id']]);
                }
            }
        } catch (Throwable) {
            // Geen geldige sleutel: het verzoek blijft gewoon niet aangemeld.
        }
    }
    return true;
}

function app_is_request(): bool
{
    return !empty($GLOBALS['app_request']);
}

function app_tokens_revoke_user(string $userId): void
{
    try {
        ensure_app_token_table();
        db_run('DELETE FROM app_tokens WHERE user_id = ?', [$userId]);
    } catch (Throwable) {
    }
}

function app_user_payload(string $userId): array
{
    $u = db_one('SELECT id, email, full_name FROM users WHERE id = ?', [$userId]) ?? [];
    $roles = array_column(db_all('SELECT role FROM user_roles WHERE user_id = ?', [$userId]), 'role');
    $role = in_array('admin', $roles, true) ? 'admin' : (in_array('planner', $roles, true) ? 'planner' : 'staff');
    return [
        'user' => [
            'id' => (string) ($u['id'] ?? ''),
            'email' => (string) ($u['email'] ?? ''),
            'full_name' => (string) (($u['full_name'] ?? '') ?: ($u['email'] ?? '')),
            'role' => $role,
        ],
        'company_name' => (string) (app_settings()['company_name'] ?? 'Werkplanning'),
        'version' => app_version(),
    ];
}

/** Acties die alleen de app gebruikt: aanmelden, eigen gegevens en afmelden. */
function app_api_handle(string $action, string $method): void
{
    if (!in_array($action, ['app-login', 'app-me', 'app-logout'], true)) {
        return;
    }
    if (!app_is_request()) {
        json_error('Onbekende actie.', 404);
    }
    if ($action === 'app-login') {
        if ($method !== 'POST') {
            json_error('Onbekende actie.', 404);
        }
        $in = json_input();
        $email = mb_strtolower(trim((string) ($in['email'] ?? '')));
        $password = (string) ($in['password'] ?? '');
        $row = db_one('SELECT id, password_hash, deactivated_at FROM users WHERE email = ?', [$email]);
        if (!$row || $row['deactivated_at'] !== null || !password_verify($password, (string) $row['password_hash'])) {
            activity_write('login-failed', null, null, null, null, 'Mislukte aanmelding (app): ' . mb_substr($email, 0, 120), $row ? ['id' => $row['id']] : ['id' => null, 'full_name' => '']);
            usleep(500000);
            json_error('E-mailadres of wachtwoord klopt niet.', 401);
        }
        ensure_app_token_table();
        $token = bin2hex(random_bytes(32));
        $uid = (string) $row['id'];
        db_run(
            'INSERT INTO app_tokens (id, user_id, token_hash, device, last_used_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP())',
            [uuid(), $uid, app_token_hash($token), mb_substr(trim((string) ($in['device'] ?? '')), 0, 120) ?: null]
        );
        $keep = db_all('SELECT id FROM app_tokens WHERE user_id = ? ORDER BY created_at DESC, id LIMIT ' . APP_TOKEN_MAX_PER_USER, [$uid]);
        $ids = array_column($keep, 'id');
        if (count($ids) === APP_TOKEN_MAX_PER_USER) {
            db_run('DELETE FROM app_tokens WHERE user_id = ? AND id NOT IN (' . implode(',', array_fill(0, count($ids), '?')) . ')', array_merge([$uid], $ids));
        }
        $who = db_one('SELECT id, full_name, email FROM users WHERE id = ?', [$uid]);
        activity_write('login', null, null, null, null, 'Aangemeld (app)', $who);
        json_out(['token' => $token] + app_user_payload($uid));
    }
    $me = require_login(true);
    if ($action === 'app-me') {
        json_out(app_user_payload((string) $me['id']));
    }
    if (!empty($GLOBALS['app_token_id'])) {
        db_run('DELETE FROM app_tokens WHERE id = ?', [$GLOBALS['app_token_id']]);
    }
    json_out(['ok' => true]);
}
