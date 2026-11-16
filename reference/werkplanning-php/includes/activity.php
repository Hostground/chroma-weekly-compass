<?php
declare(strict_types=1);

/*
 * 1.8.86 — Activiteitenlog voor de beheerder, met ongedaan maken.
 * Elke schrijvende API-actie wordt automatisch gelogd (zie activity_begin in api.php).
 */

const ACTIVITY_SECRET_COLS = ['password_hash', 'smtp_pass', 'firebase_service_account', 'confirm_secret', 'maps_server_key', 'calendar_token', 'telegram_token', 'avant_ai_key'];
const ACTIVITY_UNDO_TABLES = ['tasks', 'todo_items', 'absences', 'task_photos', 'recurring_tasks', 'users', 'app_settings'];

function ensure_activity_table(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    db_run("CREATE TABLE IF NOT EXISTS activity_log (
        id CHAR(36) NOT NULL PRIMARY KEY,
        user_id CHAR(36) NULL,
        user_name VARCHAR(255) NOT NULL DEFAULT '',
        action VARCHAR(64) NOT NULL,
        category VARCHAR(32) NOT NULL DEFAULT 'overig',
        entity_type VARCHAR(64) NULL,
        entity_id VARCHAR(64) NULL,
        summary VARCHAR(500) NOT NULL DEFAULT '',
        before_json MEDIUMTEXT NULL,
        after_json MEDIUMTEXT NULL,
        ip VARCHAR(64) NULL,
        user_agent VARCHAR(255) NULL,
        undone_at DATETIME NULL,
        undone_by CHAR(36) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY activity_created_idx (created_at),
        KEY activity_user_idx (user_id, created_at),
        KEY activity_entity_idx (entity_type, entity_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
}

/** Actie => [label, categorie, tabel|null, id-veld|null]. id-veld null bij een tabel = nieuw item. */
function activity_specs(): array
{
    return [
        'task-save' => ['Taak opgeslagen', 'taken', 'tasks', 'id'],
        'task-delete' => ['Taak verwijderd', 'taken', 'tasks', 'id'],
        'task-status' => ['Taakstatus gewijzigd', 'taken', 'tasks', 'id'],
        'task-move' => ['Taak verplaatst', 'taken', 'tasks', 'id'],
        'task-confirm' => ['Taak bevestigd', 'taken', 'tasks', 'id'],
        'task-priority' => ['Prioriteit taak gewijzigd', 'taken', 'tasks', 'id'],
        'todo-add' => ['Losse taak toegevoegd', 'meldingen', 'todo_items', null],
        'todo-report' => ['Probleem gemeld', 'meldingen', 'todo_items', null],
        'todo-toggle' => ['Losse taak afgevinkt', 'meldingen', 'todo_items', 'id'],
        'todo-priority' => ['Prioriteit losse taak gewijzigd', 'meldingen', 'todo_items', 'id'],
        'todo-schedule' => ['Melding ingepland', 'meldingen', 'todo_items', 'id'],
        'todo-delete' => ['Losse taak/melding verwijderd', 'meldingen', 'todo_items', 'id'],
        'todo-reorder' => ['Volgorde losse taken gewijzigd', 'meldingen', null, null],
        'absence-save' => ['Afwezigheid opgeslagen', 'afwezigheid', 'absences', 'id'],
        'absence-update' => ['Afwezigheid gewijzigd', 'afwezigheid', 'absences', 'id'],
        'absence-decide' => ['Afwezigheid beoordeeld', 'afwezigheid', 'absences', 'id'],
        'absence-delete' => ['Afwezigheid verwijderd', 'afwezigheid', 'absences', 'id'],
        'photo-upload' => ['Foto toegevoegd', 'fotos', 'task_photos', null],
        'photo-delete' => ['Foto verwijderd', 'fotos', 'task_photos', 'id'],
        'recurring-save' => ['Terugkerende taak opgeslagen', 'taken', 'recurring_tasks', 'id'],
        'recurring-status' => ['Terugkerende taak gepauzeerd/gestart', 'taken', 'recurring_tasks', 'id'],
        'recurring-delete' => ['Terugkerende taak verwijderd', 'taken', 'recurring_tasks', 'id'],
        'recurring-notify' => ['Meldingen terugkerende taak gewijzigd', 'taken', 'recurring_tasks', 'id'],
        'recurring-confirm' => ['Bevestiging terugkerende taak gewijzigd', 'taken', 'recurring_tasks', 'id'],
        'recurring-monthly' => ['Maandoverzicht terugkerende taak gewijzigd', 'taken', 'recurring_tasks', 'id'],
        'admin-user-save' => ['Gebruiker opgeslagen', 'gebruikers', 'users', 'userId'],
        'admin-user-active' => ['Gebruiker (de)geactiveerd', 'gebruikers', 'users', 'userId'],
        'admin-user-delete' => ['Gebruiker verwijderd', 'gebruikers', 'users', 'userId'],
        'admin-user-role' => ['Rol gewijzigd', 'gebruikers', null, null],
        'admin-user-password' => ['Wachtwoord ingesteld', 'gebruikers', null, null],
        'admin-user-send-password' => ['Nieuw wachtwoord gemaild', 'gebruikers', null, null],
        'admin-user-message' => ['Bericht gestuurd', 'gebruikers', null, null],
        'admin-settings-save' => ['Instellingen gewijzigd', 'instellingen', 'app_settings', '_one'],
        'account-profile' => ['Eigen profiel gewijzigd', 'gebruikers', 'users', '_me'],
        'account-password' => ['Eigen wachtwoord gewijzigd', 'gebruikers', null, null],
        'tikklok-done' => ['Ingeklokt / klaar gemeld', 'tikklok', null, null],
        'tikklok-out' => ['Uitgeklokt', 'tikklok', null, null],
        'avant-start' => ['Machine gestart', 'tikklok', null, null],
        'avant-stop' => ['Machine gestopt', 'tikklok', null, null],
        'avant-delete' => ['Avant-regel verwijderd', 'tikklok', null, null],
        'reminder-send' => ['Herinnering verstuurd', 'taken', null, null],
        'reminder-bulk' => ['Herinneringen verstuurd', 'taken', null, null],
        'feedback-submit' => ['Probleem of idee gemeld', 'overig', null, null],
        'backup-create' => ['Back-up gemaakt', 'instellingen', null, null],
        'backup-restore' => ['Back-up teruggezet', 'instellingen', null, null],
        'update-run' => ['App bijgewerkt', 'instellingen', null, null],
        'webauthn-login' => ['Aangemeld met vingerafdruk', 'aanmelden', null, null],
        'login' => ['Aangemeld', 'aanmelden', null, null],
        'login-failed' => ['Mislukte aanmelding', 'aanmelden', null, null],
        'logout' => ['Afgemeld', 'aanmelden', null, null],
        'undo' => ['Actie ongedaan gemaakt', 'overig', null, null],
        'media-delete' => ['Bestand verwijderd uit mediabibliotheek', 'fotos', null, null],
        'media-restore' => ['Bestand teruggezet', 'fotos', null, null],
    ];
}

function activity_categories(): array
{
    return ['taken' => 'Taken', 'meldingen' => 'Meldingen', 'afwezigheid' => 'Afwezigheid', 'tikklok' => 'Tikklok', 'gebruikers' => 'Gebruikers', 'instellingen' => 'Instellingen', 'fotos' => "Foto's", 'aanmelden' => 'Aanmelden', 'overig' => 'Overig'];
}

function activity_clean_row(?array $row): ?array
{
    if ($row === null) return null;
    foreach ($row as $c => $v) {
        if (in_array($c, ACTIVITY_SECRET_COLS, true) || preg_match('/password|secret|token|(?:^|_)key$|(?:^|_)pass$|credential|service_account/i', (string) $c)) unset($row[$c]);
        elseif (is_array($v)) $row[$c] = activity_clean_row($v);
    }
    return $row;
}

function activity_snapshot(string $table, string $id): ?array
{
    $key = $table === 'app_settings' ? 'id' : 'id';
    $row = db_one("SELECT * FROM `{$table}` WHERE `{$key}` = ?", [$id]);
    if (!$row) return null;
    $row = activity_clean_row($row);
    $rel = [];
    try {
        if ($table === 'tasks') {
            $rel['task_assignees'] = db_all('SELECT * FROM task_assignees WHERE task_id = ?', [$id]);
            $rel['task_photos'] = db_all('SELECT * FROM task_photos WHERE task_id = ?', [$id]);
        } elseif ($table === 'todo_items') {
            $rel['todo_photos'] = db_all('SELECT * FROM todo_photos WHERE todo_id = ?', [$id]);
        } elseif ($table === 'users') {
            $rel['user_roles'] = db_all('SELECT * FROM user_roles WHERE user_id = ?', [$id]);
        }
    } catch (Throwable) {
    }
    if ($rel) $row['_rel'] = $rel;
    return $row;
}

function activity_client(): array
{
    return [
        substr((string) ($_SERVER['HTTP_X_FORWARDED_FOR'] ?? $_SERVER['REMOTE_ADDR'] ?? ''), 0, 64),
        mb_substr((string) ($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 255),
    ];
}

function activity_title(?array $row): string
{
    if (!$row) return '';
    foreach (['title', 'full_name', 'reason', 'company_name', 'email'] as $k) {
        if (!empty($row[$k]) && is_string($row[$k])) return mb_substr($row[$k], 0, 120);
    }
    return '';
}

/** Schrijft één regel. Fouten in de log mogen de app nooit blokkeren. */
function activity_write(string $action, ?string $table, ?string $entityId, ?array $before, ?array $after, string $summary = '', ?array $who = null): void
{
    try {
        ensure_activity_table();
        $spec = activity_specs()[$action] ?? [ucfirst(str_replace('-', ' ', $action)), 'overig'];
        $who = $who ?? current_user();
        if ($summary === '') {
            $t = activity_title($after ?? $before);
            $summary = $spec[0] . ($t !== '' ? ': ' . $t : '');
        }
        [$ip, $ua] = activity_client();
        db_run(
            'INSERT INTO activity_log (id, user_id, user_name, action, category, entity_type, entity_id, summary, before_json, after_json, ip, user_agent, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,UTC_TIMESTAMP())',
            [
                uuid(), $who['id'] ?? null, (string) ($who['full_name'] ?? ($who['email'] ?? '')), $action, $spec[1], $table, $entityId,
                mb_substr($summary, 0, 500),
                $before !== null ? json_encode($before, JSON_UNESCAPED_UNICODE) : null,
                $after !== null ? json_encode($after, JSON_UNESCAPED_UNICODE) : null,
                $ip, $ua,
            ]
        );
    } catch (Throwable) {
    }
}

/** Start van een schrijvende API-actie: momentopname vóór, en registratie na afloop. */
function activity_begin(string $action): void
{
    if (preg_match('/^(admin-activity|admin-media|notifications-|overdue-seen|monthly-seen|geocode|push-|webauthn-(login-options|register-options)|account-prefs|account-cal-prefs|update-status|backup-download)/', $action)) return;
    $spec = activity_specs()[$action] ?? null;
    $table = $spec[2] ?? null;
    $idKey = $spec[3] ?? null;
    if (in_array($action, ['login', 'logout', 'todo-add'], true)) return; // deze registreren elke concrete actie zelf
    $in = json_input();
    $entityId = null;
    if ($table !== null) {
        if ($idKey === '_one') $entityId = '1';
        elseif ($idKey === '_me') $entityId = (string) (user_id() ?? '');
        elseif ($idKey !== null) $entityId = (string) ($in[$idKey] ?? $_POST[$idKey] ?? '');
        if ($entityId === '') $entityId = null;
    }
    $before = null;
    try { if ($table && $entityId) $before = activity_snapshot($table, $entityId); } catch (Throwable) {}
    $who = current_user();
    register_shutdown_function(static function () use ($action, $table, $entityId, $before, $who): void {
        $code = http_response_code();
        $response = $GLOBALS['activity_response'] ?? null;
        if ((is_int($code) && $code >= 400) || !is_array($response) || isset($response['error']) || error_get_last() && in_array(error_get_last()['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR], true)) {
            return;
        }
        $who = current_user() ?? $who;
        if (!$who) return;
        $id = $entityId;
        try {
            if ($table && $id === null) {
                $id = isset($response['id']) ? (string) $response['id'] : null;
            }
            $after = ($table && $id) ? activity_snapshot($table, (string) $id) : null;
        } catch (Throwable) {
            $after = null;
        }
        if ($table && $before !== null && $after !== null && activity_same($before, $after)) {
            return; // niets veranderd
        }
        activity_write($action, $table, $id, $before, $after, '', $who);
    });
}

function activity_same(?array $a, ?array $b): bool
{
    if ($a === null || $b === null) return $a === $b;
    unset($a['updated_at'], $b['updated_at']);
    return json_encode($a) === json_encode($b);
}

function activity_can_undo(array $r): bool
{
    if ($r['undone_at'] !== null || !in_array($r['entity_type'], ACTIVITY_UNDO_TABLES, true) || !$r['entity_id']) return false;
    $before = $r['before_json'] !== null;
    $after = $r['after_json'] !== null;
    if (!$before && !$after) return false;
    // Geen schijn-herstel van acties met externe of samengestelde gevolgen.
    if ($r['action'] === 'undo' || $r['entity_type'] === 'recurring_tasks' && !in_array($r['action'], ['recurring-notify', 'recurring-confirm', 'recurring-monthly'], true)) return false;
    if ($r['action'] === 'todo-schedule') return false;
    if ($r['entity_type'] === 'tasks' && !$before && $after) return false;
    if ($r['entity_type'] === 'users') return false; // account- en rolbeveiliging niet omzeilen via herstel
    if ($r['entity_type'] === 'app_settings' && !$before) return false;
    return true;
}

function activity_list(array $f, int $page, int $per = 50): array
{
    ensure_activity_table();
    $w = [];
    $a = [];
    if (!empty($f['user'])) { $w[] = 'user_id = ?'; $a[] = (string) $f['user']; }
    if (!empty($f['category'])) { $w[] = 'category = ?'; $a[] = (string) $f['category']; }
    if (!empty($f['from'])) { $w[] = 'created_at >= ?'; $a[] = local_to_utc((string) $f['from'] . ' 00:00'); }
    if (!empty($f['to'])) { $w[] = 'created_at <= ?'; $a[] = local_to_utc((string) $f['to'] . ' 23:59'); }
    if (!empty($f['q'])) { $w[] = '(summary LIKE ? OR user_name LIKE ?)'; $q = '%' . $f['q'] . '%'; $a[] = $q; $a[] = $q; }
    $where = $w ? 'WHERE ' . implode(' AND ', $w) : '';
    $total = (int) (db_one("SELECT COUNT(*) AS n FROM activity_log {$where}", $a)['n'] ?? 0);
    $page = max(1, $page);
    $off = ($page - 1) * $per;
    $rows = db_all("SELECT id, user_id, user_name, action, category, entity_type, entity_id, summary, ip, user_agent, undone_at, undone_by, created_at, before_json IS NOT NULL AS has_before, after_json IS NOT NULL AS has_after, before_json, after_json FROM activity_log {$where} ORDER BY created_at DESC LIMIT {$per} OFFSET {$off}", $a);
    $names = [];
    foreach (db_all('SELECT id, full_name, email FROM users') as $u) $names[$u['id']] = $u['full_name'] ?: $u['email'];
    $items = array_map(static function ($r) use ($names) {
        return [
            'id' => $r['id'],
            'user_name' => $r['user_name'] ?: ($names[$r['user_id']] ?? 'Systeem'),
            'action' => $r['action'],
            'category' => $r['category'],
            'summary' => $r['summary'],
            'ip' => $r['ip'],
            'device' => activity_device((string) $r['user_agent']),
            'created_at' => utc_to_iso($r['created_at']),
            'undone_at' => utc_to_iso($r['undone_at']),
            'undone_by' => $r['undone_by'] ? ($names[$r['undone_by']] ?? '') : '',
            'can_undo' => activity_can_undo($r),
            'has_details' => $r['before_json'] !== null || $r['after_json'] !== null,
        ];
    }, $rows);
    $users = array_map(static fn($id, $n) => ['id' => $id, 'name' => $n], array_keys($names), $names);
    usort($users, static fn($x, $y) => strcasecmp((string) $x['name'], (string) $y['name']));
    return ['items' => $items, 'total' => $total, 'page' => $page, 'per' => $per, 'users' => $users, 'categories' => activity_categories()];
}

function activity_device(string $ua): string
{
    $os = preg_match('/iPhone|iPad/i', $ua) ? 'iPhone/iPad' : (preg_match('/Android/i', $ua) ? 'Android' : (preg_match('/Windows/i', $ua) ? 'Windows' : (preg_match('/Mac OS/i', $ua) ? 'Mac' : (preg_match('/Linux/i', $ua) ? 'Linux' : ''))));
    $br = preg_match('/Edg\//', $ua) ? 'Edge' : (preg_match('/Firefox\//', $ua) ? 'Firefox' : (preg_match('/Chrome\//', $ua) ? 'Chrome' : (preg_match('/Safari\//', $ua) ? 'Safari' : '')));
    return trim($os . ' · ' . $br, ' ·');
}

/** Veldverschillen voor het detailvenster. */
function activity_details(string $id): array
{
    ensure_activity_table();
    $r = db_one('SELECT * FROM activity_log WHERE id = ?', [$id]);
    if (!$r) throw new RuntimeException('Logregel niet gevonden.');
    $b = $r['before_json'] ? json_decode($r['before_json'], true) : null;
    $a = $r['after_json'] ? json_decode($r['after_json'], true) : null;
    $changes = [];
    $keys = array_unique(array_merge(array_keys($b ?? []), array_keys($a ?? [])));
    foreach ($keys as $k) {
        if ($k === '_rel' || $k === 'updated_at') continue;
        $o = $b[$k] ?? null;
        $n = $a[$k] ?? null;
        if ($b !== null && $a !== null && $o === $n) continue;
        $changes[] = ['field' => $k, 'old' => $o, 'new' => $n];
    }
    return [
        'summary' => $r['summary'],
        'kind' => $b === null && $a !== null ? 'create' : ($b !== null && $a === null ? 'delete' : 'update'),
        'changes' => $changes,
        'ip' => $r['ip'],
        'user_agent' => $r['user_agent'],
        'conflict' => activity_conflict($r),
    ];
}

/** Geeft een waarschuwing terug als het item na deze actie nog gewijzigd werd. */
function activity_conflict(array $r): ?string
{
    if (!activity_can_undo($r)) return null;
    $after = $r['after_json'] ? json_decode($r['after_json'], true) : null;
    $current = activity_snapshot((string) $r['entity_type'], (string) $r['entity_id']);
    if (activity_same($after, $current)) return null;
    $later = db_one('SELECT user_name FROM activity_log WHERE entity_type = ? AND entity_id = ? AND created_at >= ? AND id <> ? AND undone_at IS NULL ORDER BY created_at DESC LIMIT 1', [$r['entity_type'], $r['entity_id'], $r['created_at'], $r['id']]);
    if ($current === null) return 'Dit item bestaat intussen niet meer.';
    return 'Dit is nadien nog aangepast' . ($later ? ' door ' . $later['user_name'] : '') . '. Toch terugzetten?';
}

function activity_insert_row(string $table, array $row): void
{
    $cols = array_values(array_filter(array_keys($row), static fn($c) => $c !== '_rel' && preg_match('/^[a-z0-9_]+$/', (string) $c)));
    if (!$cols) return;
    $sql = 'INSERT INTO `' . $table . '` (`' . implode('`,`', $cols) . '`) VALUES (' . implode(',', array_fill(0, count($cols), '?')) . ')';
    db_run($sql, array_map(static fn($c) => is_array($row[$c]) ? json_encode($row[$c]) : $row[$c], $cols));
}

function activity_undo(string $id, bool $force, array $me): array
{
    require_admin(true);
    ensure_activity_table();
    $r = db_one('SELECT * FROM activity_log WHERE id = ?', [$id]);
    if (!$r) throw new RuntimeException('Logregel niet gevonden.');
    if (!activity_can_undo($r)) throw new RuntimeException('Deze actie kan niet ongedaan gemaakt worden.');
    $conflict = activity_conflict($r);
    if ($conflict !== null && !$force) return ['conflict' => $conflict];
    $table = (string) $r['entity_type'];
    $eid = (string) $r['entity_id'];
    $before = $r['before_json'] ? json_decode($r['before_json'], true) : null;
    $after = $r['after_json'] ? json_decode($r['after_json'], true) : null;
    $current = activity_snapshot($table, $eid);
    // Herstel mag een beheerder nooit opnieuw in de planning plaatsen.
    if ($before && in_array($table, ['tasks', 'recurring_tasks', 'todo_items'], true)) {
        $ids = array_filter(array_merge([$before['assignee_id'] ?? null, $before['assigned_to'] ?? null], array_column($before['_rel']['task_assignees'] ?? [], 'user_id')));
        foreach ($ids as $uid) {
            if (db_one("SELECT user_id FROM user_roles WHERE user_id = ? AND role = 'admin'", [$uid])) throw new RuntimeException('Deze actie zou een beheerder opnieuw inplannen en kan niet teruggezet worden.');
        }
    }
    if ($before && $table === 'users' && !empty($before['deactivated_at']) && $eid === $me['id']) throw new RuntimeException('Je kunt je eigen account niet deactiveren.');
    $pdo = db();
    $pdo->beginTransaction();
    try {
        if ($before === null) {
            // Aangemaakt -> verwijderen
            if ($table === 'task_photos' && $current) media_trash_file((string) $current['storage_path'], 'task_photos', activity_clean_row($current) ?? []);
            if ($table === 'todo_items') report_delete_photos($eid);
            db_run("DELETE FROM `{$table}` WHERE id = ?", [$eid]);
        } elseif ($current === null) {
            // Verwijderd -> terugzetten
            $rel = $before['_rel'] ?? [];
            unset($before['_rel']);
            activity_insert_row($table, $before);
            foreach ($rel as $relTable => $rows) {
                if (!preg_match('/^[a-z_]+$/', (string) $relTable)) continue;
                foreach ((array) $rows as $row) activity_insert_row((string) $relTable, $row);
            }
            if ($table === 'task_photos') media_untrash((string) $before['storage_path']);
            foreach (['task_photos', 'todo_photos'] as $pt) {
                foreach ((array) ($rel[$pt] ?? []) as $p) media_untrash((string) ($p['storage_path'] ?? ''));
            }
        } else {
            // Gewijzigd -> vorige waarden
            $rel = $before['_rel'] ?? [];
            unset($before['_rel'], $before['id'], $before['updated_at'], $before['created_at']);
            $cols = array_values(array_filter(array_keys($before), static fn($c) => preg_match('/^[a-z0-9_]+$/', (string) $c)));
            if ($cols) {
                $set = implode(', ', array_map(static fn($c) => "`{$c}` = ?", $cols));
                db_run("UPDATE `{$table}` SET {$set} WHERE id = ?", array_merge(array_map(static fn($c) => $before[$c], $cols), [$eid]));
            }
            if ($table === 'tasks' && isset($rel['task_assignees'])) {
                db_run('DELETE FROM task_assignees WHERE task_id = ?', [$eid]);
                foreach ($rel['task_assignees'] as $row) activity_insert_row('task_assignees', $row);
            }
            if ($table === 'users' && isset($rel['user_roles'])) {
                db_run('DELETE FROM user_roles WHERE user_id = ?', [$eid]);
                foreach ($rel['user_roles'] as $row) activity_insert_row('user_roles', $row);
            }
        }
        db_run('UPDATE activity_log SET undone_at = UTC_TIMESTAMP(), undone_by = ? WHERE id = ?', [$me['id'], $id]);
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw new RuntimeException('Ongedaan maken mislukte: ' . $e->getMessage());
    }
    activity_write('undo', $table, $eid, $current, activity_snapshot($table, $eid), 'Ongedaan gemaakt: ' . $r['summary'], $me);
    if (function_exists('bump_change')) bump_change();
    return ['ok' => true];
}

function activity_auto_purge(): int
{
    ensure_activity_table();
    $d = (int) (cleanup_settings()['activity_days'] ?? 365);
    if ($d <= 0) return 0;
    $st = db()->prepare('DELETE FROM activity_log WHERE created_at < (UTC_TIMESTAMP() - INTERVAL ? DAY)');
    $st->execute([$d]);
    return $st->rowCount();
}
