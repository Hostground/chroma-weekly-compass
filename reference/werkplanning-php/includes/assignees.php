<?php
declare(strict_types=1);

/*
 * Meerdere medewerkers per taak (sinds 1.7.1).
 * tasks.assignee_id blijft de eerste/hoofdmedewerker (achterwaarts compatibel);
 * task_assignees bevat alle gekoppelde medewerkers. Sinds 1.7.5 bevestigt elke
 * medewerker apart; tasks.confirmed_at wordt pas gezet als iedereen bevestigd heeft.
 */

function ensure_assignee_tables(): void
{
    static $done = false;
    if ($done) {
        return;
    }
    $done = true;
    db_run("CREATE TABLE IF NOT EXISTS task_assignees (
        task_id CHAR(36) NOT NULL,
        user_id CHAR(36) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (task_id, user_id),
        KEY task_assignees_user_idx (user_id),
        CONSTRAINT task_assignees_task_fk FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
        CONSTRAINT task_assignees_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    if (!db_one("SHOW COLUMNS FROM task_assignees LIKE 'confirmed_at'")) {
        db_run('ALTER TABLE task_assignees ADD COLUMN confirmed_at DATETIME NULL');
        // Bestaande bevestigde taken: alle medewerkers als bevestigd overnemen.
        db_run('UPDATE task_assignees ta JOIN tasks t ON t.id = ta.task_id SET ta.confirmed_at = t.confirmed_at WHERE t.confirmed_at IS NOT NULL');
    }
    // 1.9.2: afwijkende uren per medewerker (NULL = volgt de taak).
    if (!db_one("SHOW COLUMNS FROM task_assignees LIKE 'custom_starts_at'")) {
        db_run('ALTER TABLE task_assignees ADD COLUMN custom_starts_at DATETIME NULL, ADD COLUMN custom_ends_at DATETIME NULL');
    }
}

/** Valideert {uid: {starts_at, ends_at}} (lokale tijd) naar UTC; enkel geselecteerde medewerkers. */
function clean_assignee_times(array $in, array $ids, bool $allDay): array
{
    $out = [];
    if ($allDay || count($ids) < 2 || !isset($in['assignee_times']) || !is_array($in['assignee_times'])) return $out;
    foreach ($in['assignee_times'] as $uid => $v) {
        if (!in_array((string) $uid, $ids, true) || !is_array($v)) continue;
        $s = local_to_utc((string) ($v['starts_at'] ?? ''));
        $e = local_to_utc((string) ($v['ends_at'] ?? ''));
        if ($s && $e && $e > $s) $out[(string) $uid] = [$s, $e];
    }
    return $out;
}

/** Slaat afwijkende uren op; medewerkers zonder afwijking volgen de taak. */
function set_task_assignee_times(string $taskId, array $times): void
{
    ensure_assignee_tables();
    db_run('UPDATE task_assignees SET custom_starts_at = NULL, custom_ends_at = NULL WHERE task_id = ?', [$taskId]);
    foreach ($times as $uid => [$s, $e]) {
        db_run('UPDATE task_assignees SET custom_starts_at = ?, custom_ends_at = ? WHERE task_id = ? AND user_id = ?', [$s, $e, $taskId, (string) $uid]);
    }
}

/** Map task_id => [user_id => [starts, ends]] (UTC) voor alle afwijkende uren. */
function task_assignee_times_map(): array
{
    static $map = null;
    if ($map === null) {
        $map = [];
        ensure_assignee_tables();
        foreach (db_all('SELECT task_id, user_id, custom_starts_at, custom_ends_at FROM task_assignees WHERE custom_starts_at IS NOT NULL AND custom_ends_at IS NOT NULL') as $r) {
            $map[$r['task_id']][(string) $r['user_id']] = [$r['custom_starts_at'], $r['custom_ends_at']];
        }
    }
    return $map;
}

/** Map user_id => bool (bevestigd) voor één taak. */
function task_assignee_confirmations(array $task): array
{
    ensure_assignee_tables();
    $rows = [];
    foreach (db_all('SELECT user_id, confirmed_at FROM task_assignees WHERE task_id = ?', [$task['id']]) as $r) {
        $rows[(string) $r['user_id']] = $r['confirmed_at'] !== null;
    }
    $out = [];
    foreach (task_assignee_ids($task) as $uid) {
        $out[$uid] = $rows[$uid] ?? (($task['confirmed_at'] ?? null) !== null);
    }
    return $out;
}

/** Zelfde als hierboven, maar met één query per verzoek (voor lijsten). */
function task_assignee_confirmations_cached(array $task): array
{
    static $map = null;
    if ($map === null) {
        $map = [];
        ensure_assignee_tables();
        foreach (db_all('SELECT task_id, user_id, confirmed_at FROM task_assignees') as $r) {
            $map[$r['task_id']][(string) $r['user_id']] = $r['confirmed_at'] !== null;
        }
    }
    $out = [];
    foreach (task_assignee_ids_cached($task) as $uid) {
        $out[$uid] = $map[$task['id']][$uid] ?? (($task['confirmed_at'] ?? null) !== null);
    }
    return $out;
}

function assignee_has_confirmed(array $task, string $userId): bool
{
    return task_assignee_confirmations($task)[$userId] ?? false;
}

/**
 * Bevestigt een taak voor één medewerker. Een planner die zelf geen medewerker
 * is, bevestigt voor iedereen. Geeft true terug als de taak nu volledig bevestigd is.
 */
function confirm_task_assignee(array $task, string $userId): bool
{
    ensure_assignee_tables();
    $ids = task_assignee_ids($task);
    if (in_array($userId, $ids, true)) {
        db_run('INSERT IGNORE INTO task_assignees (task_id, user_id) VALUES (?, ?)', [$task['id'], $userId]);
        db_run('UPDATE task_assignees SET confirmed_at = COALESCE(confirmed_at, UTC_TIMESTAMP()) WHERE task_id = ? AND user_id = ?', [$task['id'], $userId]);
    } else {
        foreach ($ids as $uid) {
            db_run('INSERT IGNORE INTO task_assignees (task_id, user_id) VALUES (?, ?)', [$task['id'], $uid]);
        }
        db_run('UPDATE task_assignees SET confirmed_at = COALESCE(confirmed_at, UTC_TIMESTAMP()) WHERE task_id = ?', [$task['id']]);
    }
    return sync_task_confirmed((string) $task['id'], $userId);
}

/** Zet tasks.confirmed_at op basis van de medewerkers; true = iedereen bevestigd. */
function sync_task_confirmed(string $taskId, ?string $by = null): bool
{
    $task = db_one('SELECT * FROM tasks WHERE id = ?', [$taskId]);
    if (!$task) {
        return false;
    }
    $conf = task_assignee_confirmations($task);
    $all = $conf && !in_array(false, $conf, true);
    if ($all && $task['confirmed_at'] === null) {
        db_run('UPDATE tasks SET confirmed_at = UTC_TIMESTAMP(), confirmed_by = ? WHERE id = ?', [$by, $taskId]);
    } elseif (!$all && $conf && $task['confirmed_at'] !== null) {
        db_run('UPDATE tasks SET confirmed_at = NULL, confirmed_by = NULL WHERE id = ?', [$taskId]);
    }
    return $all;
}

/** Schoont een lijst medewerker-ID's op (uniek, bestaand). Accepteert ook een losse assignee_id. */
function clean_assignee_ids(array $in): array
{
    $raw = [];
    if (isset($in['assignee_ids']) && is_array($in['assignee_ids'])) {
        $raw = $in['assignee_ids'];
    } elseif (!empty($in['assignee_id'])) {
        $raw = [$in['assignee_id']];
    }
    $out = [];
    foreach ($raw as $id) {
        $id = trim((string) $id);
        if ($id !== '' && !in_array($id, $out, true) && db_one('SELECT id FROM users WHERE id = ?', [$id]) && !db_one("SELECT 1 AS x FROM user_roles WHERE user_id = ? AND role = 'admin'", [$id])) {
            $out[] = $id;
        }
    }
    return $out;
}

/** Alle medewerkers van een taak (valt terug op assignee_id). */
function task_assignee_ids(array $task): array
{
    ensure_assignee_tables();
    $ids = array_map(static fn($r) => (string) $r['user_id'], db_all('SELECT user_id FROM task_assignees WHERE task_id = ? ORDER BY created_at, user_id', [$task['id']]));
    $primary = $task['assignee_id'] ?? null;
    if ($primary && !in_array($primary, $ids, true)) {
        array_unshift($ids, (string) $primary);
    }
    return $ids;
}

/** Map task_id => [user_id...] voor alle taken (één query per verzoek). */
function task_assignee_map(): array
{
    static $map = null;
    if ($map === null) {
        $map = [];
        ensure_assignee_tables();
        foreach (db_all('SELECT task_id, user_id FROM task_assignees ORDER BY created_at, user_id') as $r) {
            $map[$r['task_id']][] = (string) $r['user_id'];
        }
    }
    return $map;
}

function task_assignee_ids_cached(array $task): array
{
    $ids = task_assignee_map()[$task['id']] ?? [];
    $primary = $task['assignee_id'] ?? null;
    if ($primary && !in_array($primary, $ids, true)) {
        array_unshift($ids, (string) $primary);
    }
    return $ids;
}

/** Slaat de medewerkers op; geeft de nieuw toegevoegde ID's terug. */
function set_task_assignees(string $taskId, array $ids): array
{
    ensure_assignee_tables();
    $task = db_one('SELECT * FROM tasks WHERE id = ?', [$taskId]);
    $before = $task ? task_assignee_ids($task) : [];
    $wasConfirmed = $task && $task['confirmed_at'] !== null;
    // Bestaande rijen (met hun bevestiging) behouden; enkel verwijderde weg.
    foreach (array_diff($before, $ids) as $gone) {
        db_run('DELETE FROM task_assignees WHERE task_id = ? AND user_id = ?', [$taskId, $gone]);
    }
    foreach ($ids as $uid) {
        if (in_array($uid, $before, true) && $wasConfirmed) {
            db_run('INSERT IGNORE INTO task_assignees (task_id, user_id, confirmed_at) VALUES (?, ?, UTC_TIMESTAMP())', [$taskId, $uid]);
        } else {
            db_run('INSERT IGNORE INTO task_assignees (task_id, user_id) VALUES (?, ?)', [$taskId, $uid]);
        }
    }
    db_run('UPDATE tasks SET assignee_id = ? WHERE id = ?', [$ids[0] ?? null, $taskId]);
    if ($task) {
        sync_task_confirmed($taskId, $task['confirmed_by'] ?? null);
    }
    return array_values(array_diff($ids, $before));
}

/** SQL-fragment: taak is van deze gebruiker (hoofd- of mede-medewerker). */
function task_owned_sql(string $alias = ''): string
{
    ensure_assignee_tables();
    $p = $alias !== '' ? $alias . '.' : '';
    return "({$p}assignee_id = ? OR {$p}id IN (SELECT task_id FROM task_assignees WHERE user_id = ?))";
}

function is_task_assignee(array $task, string $userId): bool
{
    if (($task['assignee_id'] ?? null) === $userId) {
        return true;
    }
    if (empty($task['id'])) {
        return false;
    }
    ensure_assignee_tables();
    return (bool) db_one('SELECT 1 AS x FROM task_assignees WHERE task_id = ? AND user_id = ?', [$task['id'], $userId]);
}

/** Medewerkers van een terugkerende regel (CSV-kolom assignee_ids, valt terug op assignee_id). */
function recurring_assignee_ids(array $r): array
{
    $ids = array_values(array_filter(array_map('trim', explode(',', (string) ($r['assignee_ids'] ?? '')))));
    if (!$ids && !empty($r['assignee_id'])) {
        $ids = [(string) $r['assignee_id']];
    }
    return array_values(array_unique($ids));
}

function names_for(array $ids, array $names): string
{
    return implode(', ', array_map(static fn($id) => $names[$id] ?? 'Onbekend', $ids));
}
