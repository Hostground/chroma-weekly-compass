<?php
declare(strict_types=1);

/*
 * Terugkerende taken.
 *
 * Een planner legt vast wat om de zoveel tijd opnieuw moet gebeuren:
 *   - om de N dagen / weken / maanden / jaren
 *   - bij weken: optioneel op vaste weekdagen (bv. ma + do = 2 keer per week)
 *   - optioneel enkel in bepaalde maanden (bv. april t/m augustus)
 *   - status: actief, gepauzeerd of concept (concept = nog geen vaste planning)
 *
 * cron.php maakt voor elke actieve regel de echte taken aan voor de komende
 * RECURRING_HORIZON_DAYS dagen. Elke dag wordt maar één keer aangemaakt
 * (recurring_task_occurrences), dus aanpassingen gelden enkel voor de toekomst.
 */

const RECURRING_HORIZON_DAYS = 14;
const RECURRING_UNITS = ['day' => 'dag', 'week' => 'week', 'month' => 'maand', 'year' => 'jaar'];
const RECURRING_STATUSES = ['active', 'paused', 'draft'];

function ensure_recurring_tables(): void
{
    static $done = false;
    if ($done) {
        return;
    }
    $done = true;
    db_run("CREATE TABLE IF NOT EXISTS recurring_tasks (
        id CHAR(36) NOT NULL PRIMARY KEY,
        title VARCHAR(255) NOT NULL,
        description TEXT NOT NULL,
        address VARCHAR(512) NULL,
        latitude DOUBLE NULL,
        longitude DOUBLE NULL,
        assignee_id CHAR(36) NULL,
        interval_count INT NOT NULL DEFAULT 1,
        interval_unit ENUM('day','week','month','year') NOT NULL DEFAULT 'week',
        weekdays VARCHAR(20) NULL,
        active_months VARCHAR(40) NULL,
        start_date DATE NOT NULL,
        start_time CHAR(5) NOT NULL DEFAULT '08:00',
        duration_minutes INT NOT NULL DEFAULT 60,
        status ENUM('active','paused','draft') NOT NULL DEFAULT 'active',
        notify TINYINT(1) NOT NULL DEFAULT 1,
        created_by CHAR(36) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        KEY recurring_status_idx (status),
        CONSTRAINT recurring_assignee_fk FOREIGN KEY (assignee_id) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    // Sinds 1.6.16: meldingen per regel aan/uit.
    if (!db_one("SHOW COLUMNS FROM recurring_tasks LIKE 'notify'")) {
        db_run("ALTER TABLE recurring_tasks ADD COLUMN notify TINYINT(1) NOT NULL DEFAULT 1 AFTER status");
    }
    db_run("CREATE TABLE IF NOT EXISTS recurring_task_occurrences (
        id CHAR(36) NOT NULL PRIMARY KEY,
        recurring_task_id CHAR(36) NOT NULL,
        occurs_on DATE NOT NULL,
        task_id CHAR(36) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY recurring_occ_unique (recurring_task_id, occurs_on),
        CONSTRAINT recurring_occ_def_fk FOREIGN KEY (recurring_task_id) REFERENCES recurring_tasks(id) ON DELETE CASCADE,
        CONSTRAINT recurring_occ_task_fk FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    // Sinds 1.6.24: losse taak (to-do) of geplande taak per regel.
    if (!db_one("SHOW COLUMNS FROM recurring_tasks LIKE 'task_type'")) {
        db_run("ALTER TABLE recurring_tasks ADD COLUMN task_type ENUM('standard','todo') NOT NULL DEFAULT 'standard' AFTER notify");
    }
    // Sinds 1.6.25: groep / map per regel.
    if (!db_one("SHOW COLUMNS FROM recurring_tasks LIKE 'category'")) {
        db_run("ALTER TABLE recurring_tasks ADD COLUMN category VARCHAR(100) NULL AFTER task_type");
    }
    if (!db_one("SHOW COLUMNS FROM recurring_task_occurrences LIKE 'todo_id'")) {
        db_run("ALTER TABLE recurring_task_occurrences ADD COLUMN todo_id CHAR(36) NULL AFTER task_id");
    }
    // Sinds 1.6.49: per regel kiezen of ze in het maandoverzicht voor planners komt.
    if (!db_one("SHOW COLUMNS FROM recurring_tasks LIKE 'in_monthly'")) {
        db_run("ALTER TABLE recurring_tasks ADD COLUMN in_monthly TINYINT(1) NOT NULL DEFAULT 1 AFTER notify");
    }
    // Sinds 1.7.1: meerdere medewerkers en per regel kiezen of bevestiging nodig is.
    if (!db_one("SHOW COLUMNS FROM recurring_tasks LIKE 'assignee_ids'")) {
        db_run("ALTER TABLE recurring_tasks ADD COLUMN assignee_ids TEXT NULL AFTER assignee_id");
    }
    if (!db_one("SHOW COLUMNS FROM recurring_tasks LIKE 'requires_confirmation'")) {
        db_run("ALTER TABLE recurring_tasks ADD COLUMN requires_confirmation TINYINT(1) NOT NULL DEFAULT 1 AFTER notify");
    }
    // Sinds 1.8.97: starttijd optioneel; standaard hele dag.
    if (!db_one("SHOW COLUMNS FROM recurring_tasks LIKE 'all_day'")) {
        db_run("ALTER TABLE recurring_tasks ADD COLUMN all_day TINYINT(1) NOT NULL DEFAULT 1 AFTER start_time");
    }
    ensure_task_columns();
    recurring_repair_all_day_tasks();
    recurring_sync_all_day_once();
}

/** 1.8.101: herstel bestaande openstaande voorkomens eenmaal, niet bij elke regelwijziging. */
function recurring_repair_all_day_tasks(): void
{
    db_run("CREATE TABLE IF NOT EXISTS app_migrations (
        id VARCHAR(100) NOT NULL PRIMARY KEY,
        applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $migration = '1.8.101-recurring-all-day';
    if (db_one('SELECT id FROM app_migrations WHERE id = ?', [$migration])) return;
    // Instellingen kunnen nog DDL uitvoeren; laad ze vóór de transactie.
    $set = app_settings();
    $pdo = db();
    $pdo->beginTransaction();
    try {
        // De unieke sleutel voorkomt dat gelijktijdige verzoeken dubbel herstellen.
        $claimed = $pdo->prepare('INSERT IGNORE INTO app_migrations (id) VALUES (?)');
        $claimed->execute([$migration]);
        if ($claimed->rowCount() > 0) {
            $rows = db_all("SELECT t.id, o.occurs_on FROM tasks t
                JOIN recurring_task_occurrences o ON o.task_id = t.id
                JOIN recurring_tasks r ON r.id = o.recurring_task_id
                WHERE r.all_day = 1 AND t.all_day = 0 AND t.status <> 'done'");
            foreach ($rows as $row) {
                $date = (string) $row['occurs_on'];
                $start = local_to_utc($date . ' ' . sprintf('%02d:00', (int) ($set['day_start_hour'] ?? 7)));
                $end = local_to_utc($date . ' ' . sprintf('%02d:00', (int) ($set['day_end_hour'] ?? 19)));
                db_run('UPDATE tasks SET all_day = 1, starts_at = ?, ends_at = ? WHERE id = ?', [$start, $end, $row['id']]);
            }
        }
        $pdo->commit();
    } catch (Throwable $ex) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $ex;
    }
}

/** 1.8.118: openstaande (toekomstige) voorkomens van regels zonder vast uur op 'hele dag' zetten. */
function recurring_sync_all_day(?array $ruleIds = null): void
{
    $set = app_settings();
    $today = (new DateTimeImmutable('today', app_timezone()))->format('Y-m-d');
    $sql = "SELECT t.id, o.occurs_on FROM tasks t
        JOIN recurring_task_occurrences o ON o.task_id = t.id
        JOIN recurring_tasks r ON r.id = o.recurring_task_id
        WHERE r.all_day = 1 AND t.all_day = 0 AND t.status <> 'done' AND o.occurs_on >= ?";
    $params = [$today];
    if ($ruleIds !== null) {
        if (!$ruleIds) return;
        $sql .= ' AND r.id IN (' . implode(',', array_fill(0, count($ruleIds), '?')) . ')';
        $params = [...$params, ...array_values($ruleIds)];
    }
    foreach (db_all($sql, $params) as $row) {
        $date = (string) $row['occurs_on'];
        $start = local_to_utc($date . ' ' . sprintf('%02d:00', (int) ($set['day_start_hour'] ?? 7)));
        $end = local_to_utc($date . ' ' . sprintf('%02d:00', (int) ($set['day_end_hour'] ?? 19)));
        db_run('UPDATE tasks SET all_day = 1, starts_at = ?, ends_at = ? WHERE id = ?', [$start, $end, $row['id']]);
    }
}

/** 1.8.118: eenmalig herstel via het app_migrations-register. */
function recurring_sync_all_day_once(): void
{
    $migration = '1.8.118-recurring-all-day-sync';
    if (db_one('SELECT id FROM app_migrations WHERE id = ?', [$migration])) return;
    app_settings();
    $pdo = db();
    $pdo->beginTransaction();
    try {
        $claimed = $pdo->prepare('INSERT IGNORE INTO app_migrations (id) VALUES (?)');
        $claimed->execute([$migration]);
        if ($claimed->rowCount() > 0) recurring_sync_all_day();
        $pdo->commit();
    } catch (Throwable $ex) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $ex;
    }
}

/** "1,4" -> [1,4], gefilterd op een bereik. */
function recurring_int_list(?string $csv, int $min, int $max): array
{
    if ($csv === null || trim($csv) === '') {
        return [];
    }
    $out = [];
    foreach (explode(',', $csv) as $p) {
        $n = (int) trim($p);
        if ($n >= $min && $n <= $max) {
            $out[$n] = $n;
        }
    }
    ksort($out);
    return array_values($out);
}

function recurring_row_out(array $r, array $names): array
{
    return [
        'id' => $r['id'],
        'title' => $r['title'],
        'description' => $r['description'],
        'address' => $r['address'],
        'latitude' => $r['latitude'] !== null ? (float) $r['latitude'] : null,
        'longitude' => $r['longitude'] !== null ? (float) $r['longitude'] : null,
        'assignee_id' => $r['assignee_id'],
        'assignee_ids' => ($ids = recurring_assignee_ids($r)),
        'assignee_name' => $ids ? names_for($ids, $names) : '',
        'requires_confirmation' => (int) ($r['requires_confirmation'] ?? 1) === 1,
        'interval_count' => (int) $r['interval_count'],
        'interval_unit' => $r['interval_unit'],
        'weekdays' => recurring_int_list($r['weekdays'], 1, 7),
        'active_months' => recurring_int_list($r['active_months'], 1, 12),
        'start_date' => $r['start_date'],
        'start_time' => $r['start_time'],
        'all_day' => (int) ($r['all_day'] ?? 1) === 1,
        'duration_minutes' => (int) $r['duration_minutes'],
        'status' => $r['status'],
        'notify' => (int) ($r['notify'] ?? 1) === 1,
        'in_monthly' => (int) ($r['in_monthly'] ?? 1) === 1,
        'task_type' => ($r['task_type'] ?? 'standard') === 'todo' ? 'todo' : 'standard',
        'category' => (string) ($r['category'] ?? ''),
        'next_on' => $r['status'] === 'active' ? recurring_next_date($r) : null,
        'created_by' => $r['created_by'] ?? null,
        'creator_name' => !empty($r['created_by']) ? ($names[$r['created_by']] ?? '') : '',
    ];
}

/** Valt deze regel op deze (lokale) dag? */
function recurring_matches(array $r, DateTimeImmutable $day): bool
{
    $start = new DateTimeImmutable($r['start_date'], app_timezone());
    if ($day < $start) {
        return false;
    }
    $months = recurring_int_list($r['active_months'], 1, 12);
    if ($months && !in_array((int) $day->format('n'), $months, true)) {
        return false;
    }
    $n = max(1, (int) $r['interval_count']);
    switch ($r['interval_unit']) {
        case 'day':
            return ((int) $start->diff($day)->days) % $n === 0;
        case 'week':
            $days = recurring_int_list($r['weekdays'], 1, 7);
            if (!$days) {
                $days = [(int) $start->format('N')];
            }
            if (!in_array((int) $day->format('N'), $days, true)) {
                return false;
            }
            $startMonday = $start->modify('-' . ((int) $start->format('N') - 1) . ' days');
            $weeks = intdiv((int) $startMonday->diff($day)->days, 7);
            return $weeks % $n === 0;
        case 'month':
            $diff = ((int) $day->format('Y') - (int) $start->format('Y')) * 12 + ((int) $day->format('n') - (int) $start->format('n'));
            if ($diff % $n !== 0) {
                return false;
            }
            $want = min((int) $start->format('j'), (int) $day->format('t'));
            return (int) $day->format('j') === $want;
        case 'year':
            $diff = (int) $day->format('Y') - (int) $start->format('Y');
            if ($diff % $n !== 0 || $day->format('n') !== $start->format('n')) {
                return false;
            }
            $want = min((int) $start->format('j'), (int) $day->format('t'));
            return (int) $day->format('j') === $want;
    }
    return false;
}

/** Eerstvolgende datum (binnen 3 jaar) waarop de regel valt, of null. */
function recurring_next_date(array $r): ?string
{
    $day = new DateTimeImmutable('today', app_timezone());
    for ($i = 0; $i < 366 * 3 + 1; $i++) {
        if (recurring_matches($r, $day)) {
            return $day->format('Y-m-d');
        }
        $day = $day->modify('+1 day');
    }
    return null;
}

/** Maakt de taken aan voor de komende dagen. Geeft het aantal nieuwe taken terug. */
function recurring_generate(?string $onlyId = null): int
{
    ensure_recurring_tables();
    // DDL (CREATE/ALTER) sluit in MySQL een transactie impliciet af: daarom vooraf.
    ensure_assignee_tables();
    if (function_exists('ensure_report_tables')) { ensure_report_tables(); }
    $sql = "SELECT * FROM recurring_tasks WHERE status = 'active'" . ($onlyId ? ' AND id = ?' : '');
    $rows = db_all($sql, $onlyId ? [$onlyId] : []);
    $created = 0;
    // 1.10.10: open losse taken van herhalingen met meerdere medewerkers bijwerken.
    try {
        db_run("UPDATE todo_items i JOIN recurring_task_occurrences o ON o.todo_id = i.id
                JOIN recurring_tasks r ON r.id = o.recurring_task_id
                SET i.assignee_ids = r.assignee_ids
                WHERE i.is_done = 0 AND i.assignee_ids IS NULL AND r.assignee_ids LIKE '%,%'");
    } catch (Throwable) {}
    $today = new DateTimeImmutable('today', app_timezone());
    foreach ($rows as $r) {
        if (($r['task_type'] ?? 'standard') === 'todo') {
            // Losse taak: enkel op de dag zelf in de to-do lijst zetten.
            $date = $today->format('Y-m-d');
            if (recurring_matches($r, $today)
                && !db_one('SELECT id FROM recurring_task_occurrences WHERE recurring_task_id = ? AND occurs_on = ?', [$r['id'], $date])) {
                // 1.8.109: staat dezelfde losse taak nog open, dan niet dubbel zetten.
                if (function_exists('todo_find_open_duplicate') && ($dup = todo_find_open_duplicate((string) $r['title']))) {
                    try { db_run('INSERT INTO recurring_task_occurrences (id, recurring_task_id, occurs_on, task_id, todo_id) VALUES (?,?,?,NULL,?)', [uuid(), $r['id'], $date, $dup['id']]); } catch (Throwable) {}
                    continue;
                }
                $todoId = uuid();
                $pdo = db();
                $pdo->beginTransaction();
                try {
                    db_run('INSERT INTO recurring_task_occurrences (id, recurring_task_id, occurs_on, task_id, todo_id) VALUES (?,?,?,NULL,?)', [uuid(), $r['id'], $date, $todoId]);
                    db_run(
                        'INSERT INTO todo_items (id, title, description, assigned_to, assignee_ids, created_by, position) VALUES (?,?,?,?,?,?,?)',
                        [$todoId, mb_substr((string) $r['title'], 0, 255), (string) $r['description'], ($rid = recurring_assignee_ids($r))[0] ?? null, $rid ? implode(',', $rid) : null, $r['created_by'], -time()]
                    );
                    if ($pdo->inTransaction()) { $pdo->commit(); }
                    $created++;
                } catch (Throwable) {
                    if ($pdo->inTransaction()) { try { $pdo->rollBack(); } catch (Throwable) {} }
                }
            }
            continue;
        }
        for ($i = 0; $i <= RECURRING_HORIZON_DAYS; $i++) {
            $day = $today->modify('+' . $i . ' days');
            if (!recurring_matches($r, $day)) {
                continue;
            }
            $date = $day->format('Y-m-d');
            if (db_one('SELECT id FROM recurring_task_occurrences WHERE recurring_task_id = ? AND occurs_on = ?', [$r['id'], $date])) {
                continue;
            }
            if ((int) ($r['all_day'] ?? 1) === 1) {
                // 1.8.97: geen vast uur -> hele dag (dagbegin tot dageinde).
                $set = app_settings();
                $startsUtc = local_to_utc($date . ' ' . sprintf('%02d:00', (int) ($set['day_start_hour'] ?? 7)));
                $endsUtc = local_to_utc($date . ' ' . sprintf('%02d:00', (int) ($set['day_end_hour'] ?? 19)));
            } else {
                $startLocal = $date . ' ' . (preg_match('/^\d{2}:\d{2}$/', (string) $r['start_time']) ? $r['start_time'] : '08:00');
                $startsUtc = local_to_utc($startLocal);
                $endsUtc = (new DateTimeImmutable($startsUtc, new DateTimeZone('UTC')))
                    ->modify('+' . max(15, (int) $r['duration_minutes']) . ' minutes')->format('Y-m-d H:i:s');
            }
            $taskId = uuid();
            $pdo = db();
            $pdo->beginTransaction();
            try {
                db_run(
                    'INSERT INTO recurring_task_occurrences (id, recurring_task_id, occurs_on, task_id) VALUES (?,?,?,NULL)',
                    [uuid(), $r['id'], $date]
                );
                db_run(
                    'INSERT INTO tasks (id, title, description, starts_at, ends_at, all_day, status, address, latitude, longitude, assignee_id, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
                    [$taskId, $r['title'], (string) $r['description'], $startsUtc, $endsUtc, (int) ($r['all_day'] ?? 1) === 1 ? 1 : 0, 'planned', $r['address'], $r['latitude'], $r['longitude'], $r['assignee_id'], $r['created_by']]
                );
                // 1.8.38: afwezige medewerkers krijgen dit voorkomen niet.
                $recIds = array_values(array_filter(recurring_assignee_ids($r), static fn($u) => !absence_conflict((string) $u, $startsUtc, $endsUtc)));
                db_run('UPDATE tasks SET assignee_id = ? WHERE id = ?', [$recIds[0] ?? null, $taskId]);
                // 1.8.107: groep van de herhaling = categorie van de taak.
                db_run('UPDATE tasks SET category = ? WHERE id = ?', [($r['category'] ?? '') !== '' ? $r['category'] : null, $taskId]);
                if ($recIds) {
                    set_task_assignees($taskId, $recIds);
                }
                if ((int) ($r['requires_confirmation'] ?? 1) === 0) {
                    // Geen bevestiging nodig: meteen als bevestigd aanmaken.
                    db_run('UPDATE tasks SET confirmed_at = UTC_TIMESTAMP(), requires_confirmation = 0 WHERE id = ?', [$taskId]);
                    db_run('UPDATE task_assignees SET confirmed_at = UTC_TIMESTAMP() WHERE task_id = ?', [$taskId]);
                }
                db_run('UPDATE recurring_task_occurrences SET task_id = ? WHERE recurring_task_id = ? AND occurs_on = ?', [$taskId, $r['id'], $date]);
                if ($pdo->inTransaction()) { $pdo->commit(); }
                $created++;
                if ((int) ($r['notify'] ?? 1) === 1) {
                    try {
                        $fresh = db_one('SELECT * FROM tasks WHERE id = ?', [$taskId]);
                        if ($fresh) {
                            foreach (recurring_assignee_ids($r) as $uid) {
                                notify_assignment($fresh, db_one('SELECT id, email, full_name FROM users WHERE id = ?', [$uid]));
                            }
                        }
                        if ($fresh) {
                            notif_task_created($fresh, $r['created_by'] ? (string) $r['created_by'] : null);
                        }
                    } catch (Throwable) {
                        // Meldingen mogen het inplannen nooit blokkeren.
                    }
                }
            } catch (Throwable $ex) {
                if ($pdo->inTransaction()) { try { $pdo->rollBack(); } catch (Throwable) {} }
            }
        }
    }
    return $created;
}

/**
 * Wist openstaande (niet voltooide) herhaalde taken vanaf vandaag en laadt ze
 * opnieuw in volgens de huidige regels. Voltooide taken blijven behouden.
 */
function recurring_reset(?string $onlyId = null): array
{
    ensure_recurring_tables();
    $today = (new DateTimeImmutable('today', app_timezone()))->format('Y-m-d');
    $params = [$today];
    $extra = '';
    if ($onlyId) { $extra = ' AND o.recurring_task_id = ?'; $params[] = $onlyId; }
    $rows = db_all(
        "SELECT o.id AS occ_id, o.task_id, t.status FROM recurring_task_occurrences o
         LEFT JOIN tasks t ON t.id = o.task_id
         WHERE o.occurs_on >= ? AND o.todo_id IS NULL" . $extra,
        $params
    );
    $removed = 0;
    foreach ($rows as $row) {
        if ($row['task_id'] && $row['status'] === 'done') {
            continue;
        }
        try {
            if ($row['task_id']) {
                try { db_run('DELETE FROM notification_queue WHERE task_id = ?', [$row['task_id']]); } catch (Throwable) {}
                db_run('DELETE FROM task_assignees WHERE task_id = ?', [$row['task_id']]);
                db_run('DELETE FROM tasks WHERE id = ?', [$row['task_id']]);
                $removed++;
            }
            db_run('DELETE FROM recurring_task_occurrences WHERE id = ?', [$row['occ_id']]);
        } catch (Throwable) {
            // Eén mislukte taak mag de rest van de reset niet blokkeren.
        }
    }
    return ['removed' => $removed, 'created' => recurring_generate($onlyId)];
}

/** Valideert invoer uit het formulier en geeft de kolommen terug. */
function recurring_clean_input(array $in): array
{
    $title = trim((string) ($in['title'] ?? ''));
    if ($title === '') {
        json_error('Geef een titel op.');
    }
    $unit = array_key_exists($in['interval_unit'] ?? '', RECURRING_UNITS) ? $in['interval_unit'] : 'week';
    $count = max(1, min(99, (int) ($in['interval_count'] ?? 1)));
    $weekdays = $unit === 'week' ? recurring_int_list(implode(',', (array) ($in['weekdays'] ?? [])), 1, 7) : [];
    $months = recurring_int_list(implode(',', (array) ($in['active_months'] ?? [])), 1, 12);
    $startDate = (string) ($in['start_date'] ?? '');
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $startDate)) {
        $startDate = (new DateTimeImmutable('today', app_timezone()))->format('Y-m-d');
    }
    $time = (string) ($in['start_time'] ?? '08:00');
    if (!preg_match('/^\d{2}:\d{2}$/', $time)) {
        $time = '08:00';
    }
    $status = in_array($in['status'] ?? '', RECURRING_STATUSES, true) ? $in['status'] : 'active';
    return [
        'title' => $title,
        'description' => (string) ($in['description'] ?? ''),
        'address' => ($in['address'] ?? '') !== '' ? (string) $in['address'] : null,
        'latitude' => isset($in['latitude']) && $in['latitude'] !== null && $in['latitude'] !== '' ? (float) $in['latitude'] : null,
        'longitude' => isset($in['longitude']) && $in['longitude'] !== null && $in['longitude'] !== '' ? (float) $in['longitude'] : null,
        'assignee_id' => ($ids = clean_assignee_ids($in))[0] ?? null,
        'assignee_ids' => $ids ? implode(',', $ids) : null,
        'requires_confirmation' => array_key_exists('requires_confirmation', $in) ? (!empty($in['requires_confirmation']) ? 1 : 0) : 1,
        'interval_count' => $count,
        'interval_unit' => $unit,
        'weekdays' => $weekdays ? implode(',', $weekdays) : null,
        'active_months' => $months ? implode(',', $months) : null,
        'start_date' => $startDate,
        'start_time' => $time,
        'all_day' => array_key_exists('all_day', $in) ? (!empty($in['all_day']) ? 1 : 0) : 1,
        'duration_minutes' => max(15, min(1440, (int) ($in['duration_minutes'] ?? 60))),
        'status' => $status,
        'notify' => !empty($in['notify']) ? 1 : 0,
        'in_monthly' => array_key_exists('in_monthly', $in) ? (!empty($in['in_monthly']) ? 1 : 0) : 1,
        'task_type' => ($in['task_type'] ?? '') === 'todo' ? 'todo' : 'standard',
        'category' => ($c = trim(mb_substr((string) ($in['category'] ?? ''), 0, 100))) !== '' ? $c : null,
    ];
}

function recurring_save(array $data, ?string $id, string $userId): string
{
    ensure_recurring_tables();
    $cols = array_keys($data);
    if ($id) {
        $set = implode(', ', array_map(static fn($c) => "$c = ?", $cols));
        db_run("UPDATE recurring_tasks SET $set WHERE id = ?", [...array_values($data), $id]);
        recurring_sync_all_day([$id]);
        return $id;
    }
    $id = uuid();
    $all = ['id', ...$cols, 'created_by'];
    db_run(
        'INSERT INTO recurring_tasks (' . implode(',', $all) . ') VALUES (' . implode(',', array_fill(0, count($all), '?')) . ')',
        [$id, ...array_values($data), $userId]
    );
    return $id;
}

/**
 * Laadt de startlijst van terugkerende taken voor het domein (paarden, maaien,
 * onderhoud, externen). Doet niets als er al regels bestaan.
 * Taken zonder vaste planning komen als concept binnen.
 */
function recurring_seed_defaults(string $userId): int
{
    ensure_recurring_tables();
    if (db_one('SELECT id FROM recurring_tasks LIMIT 1')) {
        return 0;
    }
    $findUser = static function (string $first): ?string {
        $row = db_one('SELECT id FROM users WHERE full_name LIKE ? AND deactivated_at IS NULL ORDER BY created_at LIMIT 1', [$first . '%']);
        return $row ? (string) $row['id'] : null;
    };
    $vincent = $findUser('Vincent');
    $daniel = $findUser('Daniel');
    $tz = app_timezone();
    $today = new DateTimeImmutable('today', $tz);
    $year = (int) $today->format('Y');
    $md = static fn(int $m, int $d = 1): string => sprintf('%04d-%02d-%02d', $year, $m, $d);
    $t = $today->format('Y-m-d');
    $monThu = '1,4';

    // [titel, omschrijving, eenheid, aantal, weekdagen, maanden, startdatum, medewerker, status, duur]
    $list = [
        // Vincent
        ['Mest ruimen paddock', '', 'week', 2, null, null, $t, $vincent, 'active', 60],
        ['Controle elektriek hengsten (meten)', '', 'week', 1, null, null, $t, $vincent, 'active', 60],
        ['Hengsten pp: onderhoud met haagschaar', '', 'month', 1, null, null, $t, $vincent, 'active', 60],
        ['Mest afvoeren van pp naar hopen vooraan', 'Nog geen vaste planning.', 'week', 1, null, null, $t, $vincent, 'draft', 60],
        ['Hooi achteraan checken', 'Nog geen vaste planning.', 'week', 1, null, null, $t, $vincent, 'draft', 60],
        ['Stro in netten / soms hooi in paddock', 'Nog geen vaste planning.', 'week', 1, null, null, $t, $vincent, 'draft', 60],
        ['Herstel draden paarden', 'Nog geen vaste planning.', 'week', 1, null, null, $t, $vincent, 'draft', 60],
        ["'s Morgens paarden spelt en supplementen", 'Ook op maandag.', 'day', 1, null, null, $t, $vincent, 'active', 30],
        ['Lookolie maken', '', 'week', 3, null, null, $t, $vincent, 'active', 60],
        ['Assen pelletketel met mest mengen', '', 'month', 1, null, null, $t, $vincent, 'active', 60],
        ['Keuken: controle waterdruk pomp', '', 'week', 1, null, null, $t, $vincent, 'active', 30],
        ['Afvalgroenten naar de mesthoop', 'Als het druk is.', 'week', 1, $monThu, null, $t, $vincent, 'active', 30],
        ['Hout kampvuur aanvullen / checken', '', 'week', 1, null, null, $t, $vincent, 'active', 30],
        ['Groenten paarden', '', 'week', 1, $monThu, null, $t, $vincent, 'active', 30],
        // Daniel
        ['Zitmaaien gazons', "Wekelijks tot 2-wekelijks.\nBij het zitmaaien van de gazon in de tuin achteraan steeds zorgvuldig met de bosmaaier alle kanten en randen doen van de gazon, maar ook van de terrassen, achter de hoeken en aan de ramen van de zaal.", 'week', 1, null, null, $t, $daniel, 'active', 240],
        ['Zitmaaien paden, moestuin, voedselbos, ceremoniële cirkel, TH1, pad aan TH2', 'Voor en achter TH1, pad aan TH2. Nog geen vaste planning.', 'week', 1, null, null, $t, $daniel, 'draft', 180],
        ['Klepelmaaien pad rond domein en parking', 'Twee- tot driewekelijks. Na elke klepelbeurt het rooster achteraan de Avant uitblazen.', 'week', 2, null, null, $t, $daniel, 'active', 180],
        ['Klepelmaaien kleine weides aan de merries', 'Na elke klepelbeurt het rooster achteraan de Avant uitblazen.', 'month', 1, null, null, $t, $daniel, 'active', 120],
        ['Maaien rond glamping', '', 'month', 1, null, null, $t, $daniel, 'active', 120],
        ['Bosmaaien randen', 'Randen van serre, TH, gazons, binnenweides (hengsten eerst), Bakkemoestuin, binnenkoer, koer Klara, …', 'month', 1, null, null, $t, $daniel, 'active', 240],
        ['Onderhoud Avant', '', 'week', 1, null, null, $t, $daniel, 'active', 480],
        ['Onderhoud klepelmaaier', 'Na 3 keer gebruik. Nog geen vaste planning.', 'week', 3, null, null, $t, $daniel, 'draft', 60],
        ['Bron', '', 'week', 1, null, null, $t, $daniel, 'active', 30],
        ['Appelsap aanvullen', '', 'week', 1, $monThu, null, $t, $daniel, 'active', 30],
        ['Hout kachel aanvullen', '', 'week', 1, $monThu, null, $t, $daniel, 'active', 30],
        // Grotere taken (eventueel gezamenlijk)
        ['Snoeiafval Kor opruimen', 'Grotere taak, eventueel gezamenlijk.', 'year', 1, null, null, $md(7), null, 'active', 240],
        ['Zitbanken langs wandelpad maaien / weg op chapex / weg door bos van Jules', 'Grotere taak, eventueel gezamenlijk.', 'month', 1, null, null, $t, null, 'active', 180],
        ['Hoekweide koeien prepareren', 'Eind april.', 'year', 1, null, null, $md(4, 25), null, 'active', 240],
        ['Koeienwei vergroten / herstel en nieuwe draad / koeien naar hoekweide', 'Nog geen vaste planning.', 'year', 1, null, null, $t, null, 'draft', 240],
        ['Snoeien wilgen poelen', 'Jaarlijks in juni. In 2026 nog in de winter.', 'year', 1, null, null, $md(6), null, 'active', 240],
        ['Links en rechts van de dreef maaien / TH2 voor en achter maaien', 'Jaarlijks. Maand nog te kiezen.', 'year', 1, null, null, $t, null, 'draft', 240],
        ['Aan de parking onder de bomen maaien', 'Jaarlijks. Maand nog te kiezen.', 'year', 1, null, null, $t, null, 'draft', 120],
        ['Alle poorten paarden grondig checken en correct zetten', '', 'month', 6, null, null, $t, null, 'active', 120],
        ['Paddock wilds checken op takken', 'De twee paddock wilds grondig checken op takken die weg moeten, om verwondingen bij de paarden te vermijden.', 'month', 6, null, null, $t, null, 'active', 120],
        ['Dak water geven bij droogte', 'Wekelijks, enkel bij droogte. Activeren wanneer het droog is.', 'week', 1, null, null, $t, null, 'draft', 60],
        ['Sint-jacobskruid uittrekken en berenklauw maaien', '', 'month', 1, null, '4,5,6,7,8', $t, null, 'active', 180],
        ['Parking onkruid trekken', '', 'month', 1, null, '5,6,7,8,9', $t, null, 'active', 120],
        ['Kanten pad rond hoeve grondig maaien', 'Juni en september.', 'month', 1, null, '6,9', $t, null, 'active', 180],
        ['Kanten pad rond hoeve maaien / binnenkant rand rijhal', '', 'month', 1, null, '5,6,7,8,9,10', $t, null, 'active', 120],
        // Extern
        ['Philippe: meidoornhagen rond domein snoeien', 'Extern. In september opstarten.', 'year', 1, null, null, $md(9), null, 'active', 480],
        ['Stijn: voedselbos voor de paarden snoeien', 'Extern.', 'year', 1, null, null, $md(7), null, 'active', 480],
        ['Kor: hagen in de tuinen / wijngaard / rozelaar / andere struiken snoeien', 'Extern.', 'year', 1, null, null, $md(7), null, 'active', 480],
        ['Kor: wintertaak', 'Extern. Nog in te vullen.', 'year', 1, null, null, $t, null, 'draft', 480],
        ['Marc Mommen: knotten van de wilgen', 'Extern. Om de drie jaar, maand nog te kiezen.', 'year', 3, null, null, $t, null, 'draft', 480],
        ['Marc Mommen: hooien (ook chapex)', 'Extern.', 'year', 1, null, null, $md(6), null, 'active', 480],
        ['Marc Mommen: mest uitrijden', 'Extern. Jaarlijks, wanneer nog te bepalen.', 'year', 1, null, null, $t, null, 'draft', 480],
    ];
    foreach ($list as [$title, $desc, $unit, $count, $wd, $months, $start, $assignee, $status, $dur]) {
        recurring_save([
            'title' => $title, 'description' => $desc, 'address' => null, 'latitude' => null, 'longitude' => null,
            'assignee_id' => $assignee, 'interval_count' => $count, 'interval_unit' => $unit,
            'weekdays' => $wd, 'active_months' => $months, 'start_date' => $start, 'start_time' => '08:00',
            'duration_minutes' => $dur, 'status' => $status, 'notify' => 1,
            'task_type' => 'standard', 'category' => recurring_seed_category($title, $desc),
        ], null, $userId);
    }
    return count($list);
}

/** Kiest een logische groep voor een taak uit de startlijst. */
function recurring_seed_category(string $title, string $desc): string
{
    $t = mb_strtolower($title . ' ' . $desc);
    if (str_contains($t, 'extern')) return 'Externen';
    foreach ([
        'Paarden & Stallen' => ['mest', 'paard', 'stal', 'hooi', 'paddock', 'box', 'voeder', 'poort'],
        'Weides & Hekwerk' => ['wei', 'draad', 'hek', 'afsluiting', 'koe'],
        'Tuin & Maaien' => ['maai', 'snoei', 'onkruid', 'haag', 'hagen', 'kruid', 'berenklauw', 'gras', 'water geven'],
        'Techniek & Onderhoud' => ['tractor', 'machine', 'onderhoud', 'herstel', 'dak', 'goot', 'filter', 'olie'],
    ] as $cat => $words) {
        foreach ($words as $w) if (str_contains($t, $w)) return $cat;
    }
    return 'Algemeen';
}


/** 1.8.97: meerdere regels tegelijk aanpassen, pauzeren of verwijderen. */
function recurring_bulk(array $in): array
{
    ensure_recurring_tables();
    $ids = array_values(array_unique(array_filter(array_map('strval', (array) ($in['ids'] ?? [])), static fn($v) => $v !== '')));
    if (!$ids || count($ids) > 500) {
        json_error('Selecteer minstens één taak.');
    }
    $ph = implode(',', array_fill(0, count($ids), '?'));
    $action = (string) ($in['action'] ?? '');
    if ($action === 'delete') {
        db_run("DELETE FROM recurring_tasks WHERE id IN ($ph)", $ids);
        return ['count' => count($ids), 'created' => 0];
    }
    $f = (array) ($in['fields'] ?? []);
    $data = [];
    if ($action === 'status') {
        $f = ['status' => $in['status'] ?? ''];
    } elseif ($action !== 'update') {
        json_error('Onbekende actie.');
    }
    if (array_key_exists('status', $f)) {
        if (!in_array($f['status'], RECURRING_STATUSES, true)) json_error('Ongeldige status.');
        $data['status'] = $f['status'];
    }
    if (array_key_exists('assignee_ids', $f)) {
        $a = clean_assignee_ids(['assignee_ids' => $f['assignee_ids']]);
        $data['assignee_id'] = $a[0] ?? null;
        $data['assignee_ids'] = $a ? implode(',', $a) : null;
    }
    if (array_key_exists('category', $f)) {
        $c = trim(mb_substr((string) $f['category'], 0, 100));
        $data['category'] = $c !== '' ? $c : null;
    }
    if (array_key_exists('all_day', $f)) {
        $data['all_day'] = !empty($f['all_day']) ? 1 : 0;
        if (!$data['all_day']) {
            $t = (string) ($f['start_time'] ?? '08:00');
            $data['start_time'] = preg_match('/^\d{2}:\d{2}$/', $t) ? $t : '08:00';
            $data['duration_minutes'] = max(15, min(1440, (int) ($f['duration_minutes'] ?? 60)));
        }
    }
    foreach (['requires_confirmation', 'notify', 'in_monthly'] as $k) {
        if (array_key_exists($k, $f)) $data[$k] = !empty($f[$k]) ? 1 : 0;
    }
    $planner = null;
    if (array_key_exists('created_by', $f)) {
        $planner = valid_planner_id($f['created_by']);
        if ($planner === null) json_error('Kies een geldige planner.');
    }
    if (!$data && $planner === null) {
        json_error('Vink aan wat je wil wijzigen.');
    }
    if ($planner !== null) recurring_set_planner($ids, $planner);
    if (!$data) return ['count' => count($ids), 'created' => 0];
    $set = implode(', ', array_map(static fn($c) => "$c = ?", array_keys($data)));
    db_run("UPDATE recurring_tasks SET $set WHERE id IN ($ph)", [...array_values($data), ...$ids]);
    recurring_sync_all_day($ids);
    $created = 0;
    foreach ($ids as $id) {
        $created += recurring_generate($id);
    }
    return ['count' => count($ids), 'created' => $created];
}

/**
 * 1.10.9: zet de planner ("ingepland door") van regels én van hun nog open
 * taken vanaf vandaag. Voltooide taken en het verleden blijven ongemoeid.
 */
function recurring_set_planner(array $ids, string $plannerId): void
{
    if (!$ids) return;
    $ph = implode(',', array_fill(0, count($ids), '?'));
    db_run("UPDATE recurring_tasks SET created_by = ? WHERE id IN ($ph)", [$plannerId, ...$ids]);
    $today = (new DateTimeImmutable('today', app_timezone()))->format('Y-m-d');
    db_run("UPDATE tasks t JOIN recurring_task_occurrences o ON o.task_id = t.id
        SET t.created_by = ? WHERE o.recurring_task_id IN ($ph) AND o.occurs_on >= ? AND t.status <> 'done'", [$plannerId, ...$ids, $today]);
    try {
        db_run("UPDATE todo_items i JOIN recurring_task_occurrences o ON o.todo_id = i.id
            SET i.created_by = ? WHERE o.recurring_task_id IN ($ph) AND o.occurs_on >= ? AND i.is_done = 0", [$plannerId, ...$ids, $today]);
    } catch (Throwable) {
        // Oudere installaties zonder losse taken: niets te doen.
    }
}
