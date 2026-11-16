<?php
declare(strict_types=1);

function start_session(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    $secure = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off');
    // Sessie blijft 30 dagen geldig (ook na sluiten van de app op mobiel).
    @ini_set('session.gc_maxlifetime', (string) (30 * 86400));
    // 1.10.4: eigen sessiemap, zodat de gedeelde server-opruiming sessies niet na ~24 min wist.
    $dir = dirname(__DIR__) . '/uploads/.sessions';
    if (!is_dir($dir)) { @mkdir($dir, 0700, true); @file_put_contents($dir . '/.htaccess', "Require all denied\n"); }
    if (is_dir($dir) && is_writable($dir)) { @session_save_path($dir); }
    session_set_cookie_params([
        'lifetime' => 30 * 86400,
        'path' => '/',
        'secure' => $secure,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    session_name('werkplanning');
    session_start();
}

function current_user(): ?array
{
    static $user = null;
    static $loaded = false;
    if ($loaded) {
        return $user;
    }
    $loaded = true;
    $id = $_SESSION['user_id'] ?? null;
    if (!is_string($id)) {
        // Aangemeld blijven (30 dagen)?
        try {
            $rid = remember_consume();
        } catch (Throwable) {
            $rid = null;
        }
        if ($rid === null) {
            return null;
        }
        session_regenerate_id(true);
        $_SESSION['user_id'] = $id = $rid;
    }
    $row = db_one('SELECT id, email, full_name, phone, deactivated_at FROM users WHERE id = ?', [$id]);
    if (!$row || $row['deactivated_at'] !== null) {
        unset($_SESSION['user_id']);
        return null;
    }
    $roles = db_all('SELECT role FROM user_roles WHERE user_id = ?', [$id]);
    $list = array_column($roles, 'role');
    $row['role'] = in_array('admin', $list, true) ? 'admin' : (in_array('planner', $list, true) ? 'planner' : 'staff');
    return $user = $row;
}

function user_id(): ?string
{
    $u = current_user();
    return $u['id'] ?? null;
}

function user_role(): ?string
{
    $u = current_user();
    return $u['role'] ?? null;
}

function is_admin(): bool
{
    return user_role() === 'admin';
}

function is_planner(): bool
{
    return in_array(user_role(), ['admin', 'planner'], true);
}

/** 1.10.9: lijst van actieve planners/beheerders (voor "Ingepland door"). */
function planner_list(): array
{
    return db_all("SELECT u.id, u.full_name, u.email FROM users u JOIN user_roles r ON r.user_id = u.id WHERE r.role IN ('admin','planner') AND u.deactivated_at IS NULL GROUP BY u.id, u.full_name, u.email ORDER BY u.full_name");
}

/** 1.10.9: geeft het id terug als het een actieve planner/beheerder is, anders null. */
function valid_planner_id($id): ?string
{
    $id = trim((string) $id);
    if ($id === '') return null;
    return db_one("SELECT u.id FROM users u JOIN user_roles r ON r.user_id = u.id WHERE u.id = ? AND r.role IN ('admin','planner') AND u.deactivated_at IS NULL LIMIT 1", [$id]) ? $id : null;
}

function require_login(bool $json = false): array
{
    $user = current_user();
    if (!$user) {
        if ($json) {
            json_error('Niet aangemeld.', 401);
        }
        redirect('/?page=login');
    }
    return $user;
}

function require_planner(bool $json = true): array
{
    $user = require_login($json);
    if (!is_planner()) {
        if ($json) {
            json_error('Alleen een planner of beheerder kan dit doen.', 403);
        }
        http_response_code(403);
        exit('Geen toegang.');
    }
    return $user;
}

function require_admin(bool $json = true): array
{
    $user = require_login($json);
    if (!is_admin()) {
        if ($json) {
            json_error('Alleen een beheerder kan dit doen.', 403);
        }
        http_response_code(403);
        exit('Geen toegang.');
    }
    return $user;
}

function attempt_login(string $email, string $password, bool $remember = false): bool
{
    $row = db_one('SELECT id, password_hash, deactivated_at FROM users WHERE email = ?', [mb_strtolower(trim($email))]);
    if (!$row || $row['deactivated_at'] !== null || !password_verify($password, (string) $row['password_hash'])) {
        activity_write('login-failed', null, null, null, null, 'Mislukte aanmelding: ' . mb_substr(trim($email), 0, 120), $row ? ['id' => $row['id']] : ['id' => null, 'full_name' => '']);
        return false;
    }
    login_as((string) $row['id'], $remember);
    $who = db_one('SELECT id, full_name, email FROM users WHERE id = ?', [$row['id']]);
    activity_write('login', null, null, null, null, 'Aangemeld', $who);
    return true;
}

function login_as(string $userId, bool $remember = false): void
{
    session_regenerate_id(true);
    $_SESSION['user_id'] = $userId;
    if ($remember) {
        remember_issue($userId);
    }
}

function logout(): void
{
    if (current_user()) activity_write('logout', null, null, null, null, 'Afgemeld');
    remember_forget();
    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        $p = session_get_cookie_params();
        setcookie(session_name(), '', time() - 42000, $p['path'], $p['domain'], (bool) $p['secure'], (bool) $p['httponly']);
    }
    session_destroy();
}

function create_user(string $email, string $password, string $fullName, string $role = 'staff', ?string $phone = null): string
{
    $id = uuid();
    db_run(
        'INSERT INTO users (id, email, password_hash, full_name, phone) VALUES (?, ?, ?, ?, ?)',
        [$id, mb_strtolower(trim($email)), password_hash($password, PASSWORD_DEFAULT), $fullName, $phone ?: null]
    );
    db_run('INSERT INTO user_roles (id, user_id, role) VALUES (?, ?, ?)', [uuid(), $id, $role]);
    return $id;
}

function count_admins(): int
{
    $row = db_one("SELECT COUNT(*) AS c FROM user_roles WHERE role = 'admin'");
    return (int) ($row['c'] ?? 0);
}

/** Mag de aangemelde gebruiker deze taak zien/aanpassen? */
function can_access_task(array $task): bool
{
    return is_planner() || (user_id() !== null && is_task_assignee($task, (string) user_id()));
}

function create_reset_token(string $userId): string
{
    $token = bin2hex(random_bytes(32));
    db_run(
        'INSERT INTO password_resets (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)',
        [uuid(), $userId, hash('sha256', $token), gmdate('Y-m-d H:i:s', time() + 3600)]
    );
    return $token;
}

function consume_reset_token(string $token): ?string
{
    $row = db_one(
        'SELECT id, user_id FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP()',
        [hash('sha256', $token)]
    );
    if (!$row) {
        return null;
    }
    db_run('UPDATE password_resets SET used_at = UTC_TIMESTAMP() WHERE id = ?', [$row['id']]);
    return (string) $row['user_id'];
}
