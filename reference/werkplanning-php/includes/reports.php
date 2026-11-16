<?php
declare(strict_types=1);

/**
 * Meldingen van medewerkers: iets dat stuk is of moet gebeuren, met foto's.
 * Een melding is een losse taak (todo_items.is_report = 1) die de planner
 * later op een dag inplant; dan wordt er een gewone taak van gemaakt.
 */

const REPORT_MAX_PHOTOS = 6;

function ensure_report_tables(): void
{
    static $done = false;
    if ($done) {
        return;
    }
    $done = true;
    try {
        $cols = [];
        foreach (db_all('SHOW COLUMNS FROM todo_items') as $c) {
            $cols[(string) $c['Field']] = true;
        }
        $add = [
            'description' => 'TEXT NULL',
            'is_report' => 'TINYINT(1) NOT NULL DEFAULT 0',
            'scheduled_task_id' => 'CHAR(36) NULL',
            'latitude' => 'DECIMAL(10,7) NULL',
            'longitude' => 'DECIMAL(10,7) NULL',
            'assignee_ids' => 'TEXT NULL', // 1.10.10: meerdere medewerkers
        ];
        foreach ($add as $name => $def) {
            if (!isset($cols[$name])) {
                db_run("ALTER TABLE todo_items ADD COLUMN {$name} {$def}");
            }
        }
        db_run("CREATE TABLE IF NOT EXISTS todo_photos (
  id CHAR(36) NOT NULL PRIMARY KEY,
  todo_id CHAR(36) NOT NULL,
  storage_path VARCHAR(512) NOT NULL,
  uploaded_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY todo_photos_todo_idx (todo_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } catch (Throwable) {
        // Geen rechten om de tabel aan te passen: de rest van de app blijft werken.
    }
}

function uploads_root(): string
{
    return rtrim((string) config('uploads_dir', APP_ROOT . '/storage/uploads'), '/');
}

/** Controleert en bewaart één geüploade afbeelding. Geeft het relatieve pad terug. */
function report_store_upload(array $file, string $subdir, string $id): string
{
    if (($file['error'] ?? UPLOAD_ERR_OK) !== UPLOAD_ERR_OK || empty($file['tmp_name'])) {
        throw new RuntimeException('Een foto kwam niet goed door. Probeer opnieuw.');
    }
    if ((int) $file['size'] > 15 * 1024 * 1024) {
        throw new RuntimeException('Een foto is groter dan 15 MB.');
    }
    $info = @getimagesize((string) $file['tmp_name']);
    if ($info === false) {
        throw new RuntimeException('Eén van de bestanden is geen afbeelding.');
    }
    $ext = match ($info['mime']) {
        'image/png' => 'png',
        'image/webp' => 'webp',
        'image/gif' => 'gif',
        default => 'jpg',
    };
    $dir = uploads_root() . '/' . $subdir;
    if (!is_dir($dir) && !mkdir($dir, 0775, true) && !is_dir($dir)) {
        throw new RuntimeException('De map voor foto\'s kon niet aangemaakt worden.');
    }
    if (!move_uploaded_file((string) $file['tmp_name'], $dir . '/' . $id . '.' . $ext)) {
        throw new RuntimeException('Opslaan van een foto mislukte.');
    }
    return $subdir . '/' . $id . '.' . $ext;
}

/** Zet $_FILES[$field] (meerdere bestanden) om naar een lijst van losse bestanden. */
function report_files(string $field): array
{
    $f = $_FILES[$field] ?? null;
    if (!$f || !isset($f['name'])) {
        return [];
    }
    if (!is_array($f['name'])) {
        return ($f['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE ? [] : [$f];
    }
    $out = [];
    foreach (array_keys($f['name']) as $i) {
        if (($f['error'][$i] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) {
            continue;
        }
        $out[] = [
            'name' => $f['name'][$i],
            'tmp_name' => $f['tmp_name'][$i],
            'size' => $f['size'][$i],
            'error' => $f['error'][$i],
        ];
    }
    return $out;
}

function ensure_report_template(): void
{
    try {
        db_run(
            "INSERT IGNORE INTO email_templates (`key`, category, display_name, subject, body) VALUES (?,?,?,?,?)",
            [
                'report_created',
                'task',
                'Nieuwe melding',
                'Nieuwe melding van {{naam}}: {{taak}}',
                "Hallo,\n\n{{naam}} heeft een nieuwe melding gemaakt:\n\n{{taak}}\n{{omschrijving}}\n\nBekijk en plan de melding in via:\n{{link}}\n\nMet vriendelijke groet,\n{{bedrijf}}",
            ]
        );
    } catch (Throwable) {
    }
}

/** Planners krijgen een melding in de app, een pushbericht én een e-mail. */
function report_notify_planners(string $todoId, string $title, ?string $actorId, string $description = ''): void
{
    $actor = notif_person_name($actorId);
    ensure_report_template();
    $settings = app_settings();
    $vars = [
        'naam' => $actor,
        'taak' => $title,
        'omschrijving' => $description,
        'bedrijf' => $settings['company_name'],
        'link' => base_url('/?page=planning'),
    ];
    try {
        $planners = db_all("SELECT u.id, u.email, u.full_name FROM users u JOIN user_roles r ON r.user_id = u.id WHERE r.role IN ('admin','planner') AND u.deactivated_at IS NULL GROUP BY u.id, u.email, u.full_name");
        foreach ($planners as $p) {
            if ($p['id'] === $actorId || empty($p['email']) || !user_wants_channel((string) $p['id'], 'reports', 'email')) {
                continue;
            }
            $err = null;
            send_template_mail('report_created', (string) $p['email'], (string) $p['full_name'], $vars, $err, ['recipient_id' => (string) $p['id']]);
        }
    } catch (Throwable) {
    }
    telegram_notify_report($actor, $title, $description);
    foreach (notif_planner_ids() as $pid) {
        if ($pid === $actorId) {
            continue;
        }
        notif_add($pid, 'todo_added', $actor . ' meldde iets', $title, $actor);
        $err = null;
        if (!user_wants_channel($pid, 'reports', 'push')) continue;
        try {
            send_push($pid, 'Nieuwe melding van ' . $actor, $title, ['todoId' => $todoId], $err);
        } catch (Throwable) {
        }
    }
}

function report_delete_photos(string $todoId): void
{
    if ($todoId === '') {
        return;
    }
    foreach (db_all('SELECT storage_path FROM todo_photos WHERE todo_id = ?', [$todoId]) as $p) {
        $row = db_one('SELECT * FROM todo_photos WHERE storage_path = ? AND todo_id = ?', [$p['storage_path'], $todoId]) ?? [];
        media_trash_file((string) $p['storage_path'], 'todo_photos', $row);
    }
    db_run('DELETE FROM todo_photos WHERE todo_id = ?', [$todoId]);
    @rmdir(uploads_root() . '/todos/' . $todoId);
}

/** Afgeronde losse taken worden 48 uur na afvinken automatisch verwijderd. */
const TODO_DONE_TTL_HOURS = 48;

function todo_cleanup_expired(): int
{
    $rows = db_all(
        'SELECT id FROM todo_items WHERE is_done = 1 AND is_report = 0 AND completed_at IS NOT NULL AND completed_at < (UTC_TIMESTAMP() - INTERVAL ' . TODO_DONE_TTL_HOURS . ' HOUR)'
    );
    foreach ($rows as $r) {
        report_delete_photos((string) $r['id']);
        db_run('DELETE FROM todo_items WHERE id = ?', [$r['id']]);
    }
    return count($rows);
}

/** 1.8.109: vergelijkingssleutel voor losse taken (hoofdletters en spaties genegeerd). */
function todo_title_key(string $title): string
{
    return mb_strtolower(trim((string) preg_replace('~\s+~u', ' ', $title)));
}

/** Zoekt een openstaande losse taak (geen melding) met dezelfde titel. */
function todo_find_open_duplicate(string $title): ?array
{
    $key = todo_title_key($title);
    if ($key === '') return null;
    foreach (db_all('SELECT * FROM todo_items WHERE is_done = 0 AND is_report = 0 ORDER BY created_at, position') as $r) {
        if (todo_title_key((string) $r['title']) === $key) return $r;
    }
    return null;
}

/**
 * Voegt openstaande losse taken met dezelfde titel samen tot één taak.
 * De oudste blijft; prioriteit, toewijzing, omschrijving en foto's worden overgenomen.
 */
function todo_merge_duplicates(): int
{
    $groups = [];
    foreach (db_all('SELECT * FROM todo_items WHERE is_done = 0 AND is_report = 0 ORDER BY created_at, position') as $r) {
        $k = todo_title_key((string) $r['title']);
        if ($k !== '') $groups[$k][] = $r;
    }
    $removed = 0;
    foreach ($groups as $rows) {
        if (count($rows) < 2) continue;
        $keep = array_shift($rows);
        $prio = (int) ($keep['is_priority'] ?? 0);
        $assigned = $keep['assigned_to'];
        $desc = (string) ($keep['description'] ?? '');
        foreach ($rows as $dup) {
            $prio = max($prio, (int) ($dup['is_priority'] ?? 0));
            if ($assigned === null && $dup['assigned_to'] !== null) $assigned = $dup['assigned_to'];
            if ($desc === '' && (string) ($dup['description'] ?? '') !== '') $desc = (string) $dup['description'];
            db_run('UPDATE todo_photos SET todo_id = ? WHERE todo_id = ?', [$keep['id'], $dup['id']]);
            try { db_run('UPDATE recurring_task_occurrences SET todo_id = ? WHERE todo_id = ?', [$keep['id'], $dup['id']]); } catch (Throwable) {}
            db_run('DELETE FROM todo_items WHERE id = ?', [$dup['id']]);
            $removed++;
        }
        db_run('UPDATE todo_items SET is_priority = ?, assigned_to = ?, description = ? WHERE id = ?', [$prio, $assigned, $desc, $keep['id']]);
    }
    return $removed;
}
