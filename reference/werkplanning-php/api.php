<?php
declare(strict_types=1);

// Wordt ingeladen vanuit index.php (bootstrap en sessie zijn al actief).

$action = (string) ($_GET['api'] ?? '');
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($action === 'changes') {
    // Heartbeat: alleen een klein wijzigingsnummer, geen database, geen sessie-lock.
    $who = current_user();
    // 1.10.4: vers beveiligingstoken meesturen zodat open schermen nooit verouderen.
    $tok = $who ? csrf_token() : null;
    if (function_exists('session_write_close')) { @session_write_close(); }
    if (!$who) { json_out(['error' => 'Niet ingelogd'], 401); }
    header('Cache-Control: no-store');
    json_out(['v' => get_change(), 'csrf' => $tok]);
}

app_api_handle($action, $method);

if ($method !== 'GET') {
    require_csrf();
    // Elke schrijvende actie laat open schermen op andere toestellen verversen.
    register_shutdown_function(static function () use ($action): void {
        $code = http_response_code();
        if (is_int($code) && $code >= 400) { return; }
        if (preg_match('/^(webauthn|push-|account-|admin-absence-queue$|admin-test|admin-telegram-test|update-|backup-download|notifications-read|overdue-seen|monthly-seen|geocode)/', $action)) { return; }
        bump_change();
    });
    // 1.8.86: activiteitenlog voor de beheerder.
    activity_begin($action);
}

/** Koppeling taak -> terugkerende regel (eenmalig per verzoek geladen). */
// Melding koppelen aan een via het taakvenster aangemaakte taak:
// foto's kopiëren, melding afvinken en de melder verwittigen.
function link_todo_to_task(string $todoId, string $taskId, array $user, array $assigneeIds, string $startsUtc): void
{
    ensure_report_tables();
    $todo = db_one('SELECT * FROM todo_items WHERE id = ?', [$todoId]);
    if (!$todo || !empty($todo['scheduled_task_id'])) {
        return;
    }
    if ((int) ($todo['is_report'] ?? 0) === 1 && $todo['created_by']) {
        $t = db_one('SELECT description FROM tasks WHERE id = ?', [$taskId]);
        $desc = trim((string) ($t['description'] ?? '') . "\n\nGemeld door " . notif_person_name($todo['created_by']) . '.');
        db_run('UPDATE tasks SET description = ? WHERE id = ?', [$desc, $taskId]);
    }
    $root = uploads_root();
    foreach (db_all('SELECT * FROM todo_photos WHERE todo_id = ? ORDER BY created_at', [$todo['id']]) as $p) {
        $src = $root . '/' . $p['storage_path'];
        if (!is_file($src)) {
            continue;
        }
        $dir = $root . '/' . $taskId;
        if (!is_dir($dir)) {
            @mkdir($dir, 0775, true);
        }
        $newId = uuid();
        $ext = pathinfo($src, PATHINFO_EXTENSION) ?: 'jpg';
        if (@copy($src, $dir . '/' . $newId . '.' . $ext)) {
            db_run('INSERT INTO task_photos (id, task_id, storage_path, uploaded_by) VALUES (?,?,?,?)', [$newId, $taskId, $taskId . '/' . $newId . '.' . $ext, $p['uploaded_by']]);
        }
    }
    db_run(
        'UPDATE todo_items SET scheduled_task_id = ?, is_done = 1, completed_at = UTC_TIMESTAMP(), completed_by = ? WHERE id = ?',
        [$taskId, $user['id'], $todo['id']]
    );
    if ((int) ($todo['is_report'] ?? 0) === 1 && $todo['created_by'] && $todo['created_by'] !== $user['id'] && !in_array($todo['created_by'], $assigneeIds, true)) {
        $when = (new DateTimeImmutable($startsUtc . ' UTC'))->setTimezone(new DateTimeZone(date_default_timezone_get()))->format('d-m-Y');
        notif_add((string) $todo['created_by'], 'task_assigned', 'Je melding is ingepland', $todo['title'] . ' staat gepland op ' . $when . '.', notif_person_name($user['id']), $taskId);
    }
}

function recurring_task_map(): array
{
    static $map = null;
    if ($map === null) {
        $map = [];
        try {
            ensure_recurring_tables();
            foreach (db_all('SELECT task_id, recurring_task_id FROM recurring_task_occurrences WHERE task_id IS NOT NULL') as $o) {
                $map[$o['task_id']] = $o['recurring_task_id'];
            }
        } catch (Throwable) {
            $map = [];
        }
    }
    return $map;
}

function report_task_ids(): array
{
    static $set = null;
    if ($set === null) {
        $set = [];
        try {
            foreach (db_all('SELECT scheduled_task_id FROM todo_items WHERE is_report = 1 AND scheduled_task_id IS NOT NULL') as $r) $set[$r['scheduled_task_id']] = true;
        } catch (Throwable) {
            $set = [];
        }
    }
    return $set;
}

function task_row_out(array $t, array $names): array
{
    $rec = recurring_task_map();
    return [
        'id' => $t['id'],
        'title' => $t['title'],
        'description' => $t['description'],
        'starts_at' => utc_to_iso($t['starts_at']),
        'ends_at' => utc_to_iso($t['ends_at']),
        'all_day' => task_is_all_day($t),
        'status' => $t['status'],
        'address' => $t['address'],
        'latitude' => $t['latitude'] !== null ? (float) $t['latitude'] : null,
        'longitude' => $t['longitude'] !== null ? (float) $t['longitude'] : null,
        'map_points' => map_points_out($t['map_points'] ?? null),
        'assignee_id' => $t['assignee_id'],
        'assignee_ids' => ($ids = task_assignee_ids_cached($t)),
        'assignee_confirmed' => ($conf = task_assignee_confirmations_cached($t)),
        'assignees' => array_map(static fn($id) => ['id' => $id, 'name' => $names[$id] ?? 'Onbekend', 'confirmed' => (bool) ($conf[(string) $id] ?? false)], $ids),
        'assignee_times' => ($times = array_map(static fn($p) => ['starts_at' => utc_to_iso($p[0]), 'ends_at' => utc_to_iso($p[1])], task_assignee_times_map()[$t['id']] ?? [])),
        'assignee_name' => $ids ? implode(', ', array_map(static function ($id) use ($names, $times) {
            $n = $names[$id] ?? 'Onbekend';
            if (!isset($times[$id])) return $n;
            $f = static fn($iso) => (new DateTimeImmutable((string) $iso))->setTimezone(app_timezone())->format('H:i');
            return $n . ' (' . $f($times[$id]['starts_at']) . '–' . $f($times[$id]['ends_at']) . ')';
        }, $ids)) : '',
        'created_by' => $t['created_by'],
        'creator_name' => $t['created_by'] ? ($names[$t['created_by']] ?? '') : '',
        'from_report' => isset(report_task_ids()[$t['id']]),
        'confirmed_at' => utc_to_iso($t['confirmed_at']),
        'is_priority' => (bool) (int) ($t['is_priority'] ?? 0),
        'requires_confirmation' => (int) ($t['requires_confirmation'] ?? 1) === 1,
        'confirmed_by' => $t['confirmed_by'],
        'recurring_task_id' => $rec[$t['id']] ?? null,
        'category' => $t['category'] ?? null,
    ];
}

function name_map(): array
{
    $map = [];
    foreach (db_all('SELECT id, full_name, email FROM users') as $u) {
        $map[$u['id']] = $u['full_name'] ?: ($u['email'] ?? 'Onbekend');
    }
    return $map;
}

switch ($action) {
    /* ---------- Vingerafdruk (WebAuthn) ---------- */
    /* ---------- 1.8.86: activiteitenlog en mediabibliotheek (beheerder) ---------- */
    case 'admin-activity': {
        require_admin(true);
        json_out(activity_list($_GET, (int) ($_GET['p'] ?? 1)) + ['settings' => cleanup_settings()]);
    }
    case 'admin-activity-detail': {
        require_admin(true);
        try { json_out(activity_details((string) ($_GET['id'] ?? ''))); } catch (RuntimeException $e) { json_error($e->getMessage(), 404); }
    }
    case 'admin-activity-undo': {
        $me = require_admin(true);
        if ($method !== 'POST') json_error('Ongeldige methode.', 405);
        $in = json_input();
        try { json_out(activity_undo((string) ($in['id'] ?? ''), !empty($in['force']), $me)); } catch (RuntimeException $e) { json_error($e->getMessage()); }
    }
    case 'admin-media': {
        require_admin(true);
        json_out(media_list($_GET, (int) ($_GET['p'] ?? 1)) + ['settings' => cleanup_settings()]);
    }
    case 'admin-media-file': {
        require_admin(true);
        $r = media_resolve((string) ($_GET['key'] ?? ''));
        if (!$r || !is_file($r[0])) { http_response_code(404); exit('Niet gevonden.'); }
        while (ob_get_level() > 0) { ob_end_clean(); }
        header('Content-Type: ' . media_mime($r[0]));
        header('X-Content-Type-Options: nosniff');
        header('Content-Length: ' . filesize($r[0]));
        header('Cache-Control: private, max-age=3600');
        if (!empty($_GET['download'])) header('Content-Disposition: attachment; filename="' . basename($r[0]) . '"');
        readfile($r[0]);
        exit;
    }
    case 'admin-media-delete': {
        require_admin(true);
        if ($method !== 'POST') json_error('Ongeldige methode.', 405);
        $n = 0;
        foreach ((array) (json_input()['keys'] ?? []) as $k) $n += media_delete((string) $k);
        json_out(['ok' => true, 'deleted' => $n]);
    }
    case 'admin-media-restore': {
        require_admin(true);
        if ($method !== 'POST') json_error('Ongeldige methode.', 405);
        $n = 0; $errors = [];
        foreach ((array) (json_input()['keys'] ?? []) as $k) {
            $k = (string) $k;
            if (!str_starts_with($k, 'trash:')) continue;
            try { media_restore(substr($k, 6)); $n++; } catch (RuntimeException $e) { $errors[] = $e->getMessage(); }
        }
        json_out(['ok' => true, 'restored' => $n, 'errors' => $errors]);
    }
    case 'admin-media-purge': {
        require_admin(true);
        if ($method !== 'POST') json_error('Ongeldige methode.', 405);
        $in = json_input();
        json_out(media_purge(!empty($in['orphan']), max(0, (int) ($in['days'] ?? 0)), (string) ($in['source'] ?? ''), !empty($in['dry_run'])));
    }
    case 'admin-media-zip': {
        require_admin(true);
        if (!class_exists('ZipArchive')) json_error('Zip wordt niet ondersteund op deze server.', 500);
        $keys = array_filter(explode(',', (string) ($_GET['keys'] ?? '')));
        $tmp = tempnam(sys_get_temp_dir(), 'media');
        $zip = new ZipArchive();
        $zip->open($tmp, ZipArchive::OVERWRITE);
        foreach ($keys as $k) {
            $r = media_resolve(rawurldecode($k));
            if ($r && is_file($r[0])) $zip->addFile($r[0], str_replace('/', '_', (string) $r[1]['path']));
        }
        $zip->close();
        while (ob_get_level() > 0) { ob_end_clean(); }
        header('Content-Type: application/zip');
        header('Content-Disposition: attachment; filename="media-' . date('Ymd-His') . '.zip"');
        header('Content-Length: ' . filesize($tmp));
        readfile($tmp);
        @unlink($tmp);
        exit;
    }

    case 'webauthn-login-options': {
        json_out(webauthn_login_options());
    }
    case 'webauthn-login': {
        $in = json_input();
        try {
            $uid = webauthn_login($in);
        } catch (Throwable $ex) {
            json_error($ex instanceof RuntimeException ? $ex->getMessage() : 'Aanmelden met vingerafdruk mislukte.', 400);
        }
        login_as($uid, !empty($in['remember']));
        json_out(['ok' => true]);
    }
    case 'webauthn-register-options': {
        $user = require_login(true);
        json_out(webauthn_register_options($user));
    }
    case 'webauthn-register': {
        $user = require_login(true);
        try {
            webauthn_register($user, json_input());
        } catch (Throwable $ex) {
            json_error($ex instanceof RuntimeException ? $ex->getMessage() : 'Instellen mislukte.', 400);
        }
        json_out(['ok' => true]);
    }
    case 'webauthn-list': {
        $user = require_login(true);
        ensure_login_tables();
        $rows = db_all('SELECT id, name, created_at, last_used_at FROM webauthn_credentials WHERE user_id = ? ORDER BY created_at', [$user['id']]);
        json_out(array_map(static fn($r) => [
            'id' => $r['id'], 'name' => $r['name'],
            'created_at' => utc_to_iso($r['created_at']), 'last_used_at' => utc_to_iso($r['last_used_at']),
        ], $rows));
    }
    case 'webauthn-delete': {
        $user = require_login(true);
        ensure_login_tables();
        db_run('DELETE FROM webauthn_credentials WHERE id = ? AND user_id = ?', [(string) (json_input()['id'] ?? ''), $user['id']]);
        json_out(['ok' => true]);
    }

    /* ---------- Taken ---------- */
    /* ---------- Terugkerende taken ---------- */
    case 'recurring': {
        require_planner(true);
        ensure_recurring_tables();
        $names = name_map();
        $rows = db_all("SELECT * FROM recurring_tasks ORDER BY FIELD(status,'active','draft','paused'), title");
        json_out(array_map(static fn(array $r): array => recurring_row_out($r, $names), $rows));
    }
    case 'recurring-save': {
        $user = require_planner(true);
        ensure_recurring_tables();
        $in = json_input();
        $id = ($in['id'] ?? '') !== '' ? (string) $in['id'] : null;
        if ($id && !db_one('SELECT id FROM recurring_tasks WHERE id = ?', [$id])) {
            json_error('Niet gevonden.', 404);
        }
        $id = recurring_save(recurring_clean_input($in), $id, (string) $user['id']);
        if (array_key_exists('created_by', $in) && ($pid = valid_planner_id($in['created_by']))) {
            recurring_set_planner([$id], $pid);
        }
        $made = recurring_generate($id);
        json_out(['ok' => true, 'id' => $id, 'created' => $made]);
    }
    case 'recurring-status': {
        require_planner(true);
        ensure_recurring_tables();
        $in = json_input();
        $status = in_array($in['status'] ?? '', RECURRING_STATUSES, true) ? $in['status'] : null;
        if ($status === null) {
            json_error('Onbekende status.');
        }
        db_run('UPDATE recurring_tasks SET status = ? WHERE id = ?', [$status, (string) ($in['id'] ?? '')]);
        $made = $status === 'active' ? recurring_generate((string) $in['id']) : 0;
        json_out(['ok' => true, 'created' => $made]);
    }
    case 'recurring-notify': {
        require_planner(true);
        ensure_recurring_tables();
        $in = json_input();
        db_run('UPDATE recurring_tasks SET notify = ? WHERE id = ?', [!empty($in['notify']) ? 1 : 0, (string) ($in['id'] ?? '')]);
        json_out(['ok' => true]);
    }
    case 'recurring-confirm': {
        require_planner(true);
        ensure_recurring_tables();
        $in = json_input();
        db_run('UPDATE recurring_tasks SET requires_confirmation = ? WHERE id = ?', [!empty($in['requires_confirmation']) ? 1 : 0, (string) ($in['id'] ?? '')]);
        json_out(['ok' => true]);
    }
    case 'recurring-monthly': {
        require_planner(true);
        ensure_recurring_tables();
        $in = json_input();
        db_run('UPDATE recurring_tasks SET in_monthly = ? WHERE id = ?', [!empty($in['in_monthly']) ? 1 : 0, (string) ($in['id'] ?? '')]);
        json_out(['ok' => true]);
    }
    case 'recurring-delete': {
        require_planner(true);
        ensure_recurring_tables();
        $in = json_input();
        // Reeds aangemaakte taken blijven staan in de planning.
        db_run('DELETE FROM recurring_tasks WHERE id = ?', [(string) ($in['id'] ?? '')]);
        json_out(['ok' => true]);
    }
    case 'recurring-bulk': {
        require_planner(true);
        json_out(['ok' => true] + recurring_bulk(json_input()));
    }
    case 'recurring-generate': {
        require_planner(true);
        json_out(['ok' => true, 'created' => recurring_generate()]);
    }
    case 'recurring-reset': {
        require_planner(true);
        $in = json_input();
        $id = isset($in['id']) && $in['id'] !== '' ? (string) $in['id'] : null;
        json_out(['ok' => true] + recurring_reset($id));
    }
    case 'recurring-seed': {
        $user = require_planner(true);
        $count = recurring_seed_defaults((string) $user['id']);
        if ($count === 0) {
            json_error('Er staan al terugkerende taken in de lijst.');
        }
        json_out(['ok' => true, 'count' => $count, 'created' => recurring_generate()]);
    }

    /* ---------- Afwezigheid (1.8.38) ---------- */
    case 'absences': {
        require_login(true);
        ensure_absence_table();
        $where = [];
        $params = [];
        if (!is_planner() || !empty($_GET['mine'])) {
            $where[] = 'user_id = ?';
            $params[] = user_id();
        }
        if (is_planner() && !empty($_GET['user'])) {
            $where[] = 'user_id = ?';
            $params[] = (string) $_GET['user'];
        }
        if (!empty($_GET['from']) && !empty($_GET['to'])) {
            $where[] = 'starts_at < ? AND ends_at > ?';
            $params[] = local_to_utc((string) $_GET['to']);
            $params[] = local_to_utc((string) $_GET['from']);
        } else {
            $where[] = 'ends_at > ?';
            $params[] = (new DateTimeImmutable(!empty($_GET['past']) ? '-365 days' : '-30 days', new DateTimeZone('UTC')))->format('Y-m-d H:i:s');
        }
        if (empty($_GET['all'])) {
            $where[] = "status <> 'rejected'";
        }
        $names = name_map();
        $rows = db_all('SELECT * FROM absences WHERE ' . implode(' AND ', $where) . ' ORDER BY starts_at', $params);
        $items = array_map(static fn($a) => absence_row_out($a, $names), $rows);
        if (is_planner() && !empty($_GET['clashes'])) {
            foreach ($items as $i => $it) {
                if ($it['status'] === 'rejected') continue;
                $c = absence_task_clashes((string) $rows[$i]['user_id'], (string) $rows[$i]['starts_at'], (string) $rows[$i]['ends_at']);
                $items[$i]['clashes'] = array_map(static fn($t) => ['id' => $t['id'], 'title' => $t['title'], 'starts_at' => utc_to_iso($t['starts_at'])], $c);
            }
        }
        json_out(['items' => $items, 'requires_approval' => absence_requires_approval(), 'can_manage' => is_planner(), 'pending_count' => is_planner() ? absence_pending_count() : 0]);
    }

    case 'absence-save': {
        $user = require_login(true);
        ensure_absence_table();
        $in = json_input();
        $target = (string) ($in['user_id'] ?? '') !== '' && is_planner() ? (string) $in['user_id'] : (string) $user['id'];
        $part = in_array($in['part'] ?? 'full', ['full', 'morning', 'afternoon', 'custom'], true) ? (string) $in['part'] : 'full';
        try {
            [$su, $eu] = absence_range((string) ($in['from'] ?? ''), (string) ($in['to'] ?? ''), $part, (string) ($in['start'] ?? ''), (string) ($in['end'] ?? ''));
        } catch (InvalidArgumentException $ex) {
            json_error($ex->getMessage());
        }
        if (db_one("SELECT id FROM absences WHERE user_id = ? AND status <> 'rejected' AND starts_at < ? AND ends_at > ?", [$target, $eu, $su])) {
            json_error('Er staat al een afwezigheid in deze periode.');
        }
        // 1.10.27: overlappende taken blokkeren niet meer; de planner krijgt een opvallende e-mail.
        $clashes = absence_task_clashes($target, $su, $eu);
        $reason = trim((string) ($in['reason'] ?? ''));
        $status = 'approved';
        $id = uuid();
        db_run(
            'INSERT INTO absences (id, user_id, starts_at, ends_at, part, reason, status, created_by, decided_by, decided_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
            [$id, $target, $su, $eu, $part, $reason !== '' ? mb_substr($reason, 0, 255) : null, $status, $user['id'], $status === 'approved' ? $user['id'] : null, $status === 'approved' ? gmdate('Y-m-d H:i:s') : null]
        );
        $row = db_one('SELECT * FROM absences WHERE id = ?', [$id]);
        $actor = notif_person_name((string) $user['id']);
        if ($target !== $user['id']) {
            notif_add($target, 'absence', 'Afwezigheid ingepland', absence_label($row), $actor);
        }
        absence_queue_add($id, (string) $user['id'], 'create');
        json_out(['ok' => true, 'id' => $id, 'status' => $status, 'clashes' => array_map(static fn($t) => ['id' => $t['id'], 'title' => $t['title'], 'starts_at' => utc_to_iso($t['starts_at']), 'ends_at' => utc_to_iso($t['ends_at'])], $clashes)]);
    }

    case 'absence-decide': {
        $user = require_planner(true);
        ensure_absence_table();
        $in = json_input();
        $a = db_one('SELECT * FROM absences WHERE id = ?', [(string) ($in['id'] ?? '')]);
        if (!$a) json_error('Afwezigheid niet gevonden.', 404);
        $approve = !empty($in['approve']);
        if ($approve && ($clashes = absence_task_clashes((string) $a['user_id'], (string) $a['starts_at'], (string) $a['ends_at']))) {
            json_error('Er staan nog ' . count($clashes) . ' taken gepland in deze periode (o.a. ' . $clashes[0]['title'] . '). Herplan ze eerst.', 409);
        }
        db_run('UPDATE absences SET status = ?, decided_by = ?, decided_at = UTC_TIMESTAMP() WHERE id = ?', [$approve ? 'approved' : 'rejected', $user['id'], $a['id']]);
        notif_add((string) $a['user_id'], 'absence', $approve ? 'Afwezigheid goedgekeurd' : 'Afwezigheid afgewezen', absence_label($a), notif_person_name((string) $user['id']));
        json_out(['ok' => true]);
    }

    /* 1.8.124: bestaande afwezigheid bewerken (zelfde controles als nieuw). */
    case 'absence-update': {
        $user = require_login(true);
        ensure_absence_table();
        $in = json_input();
        $a = db_one('SELECT * FROM absences WHERE id = ?', [(string) ($in['id'] ?? '')]);
        if (!$a || ($a['user_id'] !== $user['id'] && !is_planner())) json_error('Afwezigheid niet gevonden.', 404);
        $target = (string) ($in['user_id'] ?? '') !== '' && is_planner() ? (string) $in['user_id'] : (string) $a['user_id'];
        $part = in_array($in['part'] ?? 'full', ['full', 'morning', 'afternoon', 'custom'], true) ? (string) $in['part'] : 'full';
        try {
            [$su, $eu] = absence_range((string) ($in['from'] ?? ''), (string) ($in['to'] ?? ''), $part, (string) ($in['start'] ?? ''), (string) ($in['end'] ?? ''));
        } catch (InvalidArgumentException $ex) {
            json_error($ex->getMessage());
        }
        if (db_one("SELECT id FROM absences WHERE user_id = ? AND id <> ? AND status <> 'rejected' AND starts_at < ? AND ends_at > ?", [$target, $a['id'], $eu, $su])) {
            json_error('Er staat al een afwezigheid in deze periode.');
        }
        // 1.10.27: overlappende taken blokkeren niet meer; de planner krijgt een opvallende e-mail.
        $clashes = absence_task_clashes($target, $su, $eu);
        $reason = trim((string) ($in['reason'] ?? ''));
        $status = 'approved';
        $decided = true;
        db_run(
            'UPDATE absences SET user_id = ?, starts_at = ?, ends_at = ?, part = ?, reason = ?, status = ?, decided_by = ?, decided_at = UTC_TIMESTAMP() WHERE id = ?',
            [$target, $su, $eu, $part, $reason !== '' ? mb_substr($reason, 0, 255) : null, $status, $user['id'], $a['id']]
        );
        $row = db_one('SELECT * FROM absences WHERE id = ?', [$a['id']]);
        $actor = notif_person_name((string) $user['id']);
        if ($target !== $user['id']) {
            notif_add($target, 'absence', 'Afwezigheid gewijzigd', absence_label($row), $actor);
        }
        absence_queue_add((string) $a['id'], (string) $user['id'], 'update');
        json_out(['ok' => true, 'id' => $a['id'], 'status' => $status, 'clashes' => array_map(static fn($t) => ['id' => $t['id'], 'title' => $t['title'], 'starts_at' => utc_to_iso($t['starts_at']), 'ends_at' => utc_to_iso($t['ends_at'])], $clashes)]);
    }

    case 'absence-delete': {
        $user = require_login(true);
        ensure_absence_table();
        $in = json_input();
        $a = db_one('SELECT * FROM absences WHERE id = ?', [(string) ($in['id'] ?? '')]);
        if (!$a || ($a['user_id'] !== $user['id'] && !is_planner())) json_error('Afwezigheid niet gevonden.', 404);
        db_run('DELETE FROM absences WHERE id = ?', [$a['id']]);
        json_out(['ok' => true]);
    }

    /* 1.8.51: globaal zoeken (bovenbalk). */
    case 'search': {
        require_login(true);
        ensure_task_columns();
        ensure_recurring_tables();
        $q = trim((string) ($_GET['q'] ?? ''));
        $scope = (string) ($_GET['scope'] ?? '');
        $limit = max(1, min(50, (int) ($_GET['limit'] ?? 5)));
        $person = (string) ($_GET['person'] ?? '');
        $status = (string) ($_GET['status'] ?? '');
        $like = '%' . str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $q) . '%';
        $names = name_map();
        $out = ['tasks' => [], 'todos' => [], 'people' => [], 'reports' => [], 'avant' => []];
        $want = static fn(string $k): bool => $scope === '' || $scope === $k;
        $hasFilter = $person !== '' || $status !== '' || (!empty($_GET['from']) && !empty($_GET['to']));
        if ($q === '' && !$hasFilter) json_out($out);
        if ($want('tasks')) {
            $w = []; $p = [];
            if ($q !== '') { $w[] = '(title LIKE ? OR description LIKE ? OR address LIKE ?)'; array_push($p, $like, $like, $like); }
            if (!is_planner()) { $w[] = task_owned_sql(); $p[] = user_id(); $p[] = user_id(); }
            if ($person !== '') { $w[] = task_owned_sql(); $p[] = $person; $p[] = $person; }
            if (!empty($_GET['from']) && !empty($_GET['to'])) { $w[] = 'starts_at >= ? AND starts_at < ?'; $p[] = local_to_utc((string) $_GET['from']); $p[] = local_to_utc((string) $_GET['to']); }
            if ($status === 'unconfirmed') $w[] = "confirmed_at IS NULL AND status <> 'done'";
            elseif (in_array($status, ['planned', 'in_progress', 'done'], true)) { $w[] = 'status = ?'; $p[] = $status; }
            $sql = 'SELECT * FROM tasks' . ($w ? ' WHERE ' . implode(' AND ', $w) : '') . ' ORDER BY ABS(TIMESTAMPDIFF(MINUTE, starts_at, UTC_TIMESTAMP())) LIMIT ' . ($limit + 1);
            $out['tasks'] = array_map(static fn(array $t): array => task_row_out($t, $names), db_all($sql, $p));
        }
        $textOnly = $status === '' && empty($_GET['from']);
        if ($q !== '' && $textOnly && $want('todos')) {
            ensure_report_tables();
            $w = ['(title LIKE ? OR description LIKE ?)', 'is_report = 0']; $p = [$like, $like];
            if (!is_planner()) { $w[] = '(assigned_to IS NULL OR assigned_to = ? OR FIND_IN_SET(?, assignee_ids))'; $p[] = user_id(); $p[] = user_id(); }
            if ($person !== '') { $w[] = 'assigned_to = ?'; $p[] = $person; }
            foreach (db_all('SELECT id, title, is_done, assigned_to FROM todo_items WHERE ' . implode(' AND ', $w) . ' ORDER BY is_done, position LIMIT ' . ($limit + 1), $p) as $r) {
                $out['todos'][] = ['id' => $r['id'], 'title' => $r['title'], 'done' => (bool) $r['is_done'], 'who' => $r['assigned_to'] ? ($names[$r['assigned_to']] ?? '') : 'Hele team'];
            }
        }
        if ($q !== '' && $textOnly && $want('reports')) {
            ensure_report_tables();
            $w = ['(title LIKE ? OR description LIKE ?)', 'is_report = 1']; $p = [$like, $like];
            if (!is_planner()) { $w[] = 'created_by = ?'; $p[] = user_id(); }
            foreach (db_all('SELECT id, title, is_done, created_by, created_at FROM todo_items WHERE ' . implode(' AND ', $w) . ' ORDER BY created_at DESC LIMIT ' . ($limit + 1), $p) as $r) {
                $out['reports'][] = ['id' => $r['id'], 'title' => $r['title'], 'done' => (bool) $r['is_done'], 'who' => $names[$r['created_by']] ?? '', 'at' => utc_to_iso($r['created_at'])];
            }
        }
        if ($q !== '' && $person === '' && $textOnly && is_planner() && $want('people')) {
            foreach (db_all('SELECT id, full_name, email FROM users WHERE deactivated_at IS NULL AND (full_name LIKE ? OR email LIKE ?) ORDER BY full_name LIMIT ' . ($limit + 1), [$like, $like]) as $u) {
                $out['people'][] = ['id' => $u['id'], 'name' => $u['full_name'] ?: $u['email'], 'email' => $u['email']];
            }
        }
        if ($q !== '' && $textOnly && $want('avant') && has_permission('avant')) {
            ensure_machine_tables();
            $p = [$like, $like]; $w = '(u.full_name LIKE ? OR m.name LIKE ?)';
            if ($person !== '') { $w .= ' AND s.user_id = ?'; $p[] = $person; }
            foreach (db_all('SELECT s.id, s.started_at, s.ended_at, s.start_hours, s.end_hours, s.user_id, m.name FROM machine_sessions s JOIN machines m ON m.id = s.machine_id LEFT JOIN users u ON u.id = s.user_id WHERE ' . $w . ' ORDER BY s.started_at DESC LIMIT ' . ($limit + 1), $p) as $r) {
                $out['avant'][] = ['id' => $r['id'], 'machine' => $r['name'], 'who' => $names[$r['user_id']] ?? '', 'started_at' => utc_to_iso($r['started_at']), 'running' => $r['ended_at'] === null, 'hours' => $r['end_hours'] !== null ? round((float) $r['end_hours'] - (float) $r['start_hours'], 2) : null];
            }
        }
        json_out($out);
    }

    case 'tasks': {
        require_login(true);
        ensure_task_columns();
        avant_service_tasks_rollover();
        ensure_recurring_tables();
        $params = [];
        $where = [];
        if (!is_planner()) {
            $where[] = task_owned_sql();
            $params[] = user_id();
            $params[] = user_id();
        }
        if (!empty($_GET['from']) && !empty($_GET['to'])) {
            $where[] = 'starts_at >= ? AND starts_at < ?';
            $params[] = local_to_utc((string) $_GET['from']);
            $params[] = local_to_utc((string) $_GET['to']);
        }
        $sql = 'SELECT * FROM tasks' . ($where ? ' WHERE ' . implode(' AND ', $where) : '') . ' ORDER BY starts_at';
        $names = name_map();
        $rows = db_all($sql, $params);
        $unread = task_unread_message_counts(array_map(static fn(array $r): string => (string) $r['id'], $rows), (string) user_id());
        json_out(array_map(static function (array $t) use ($names, $unread): array {
            $o = task_row_out($t, $names);
            $o['unread_messages'] = $unread[(string) $t['id']] ?? 0;
            return $o;
        }, $rows));
    }

    case 'task': {
        require_login(true);
        ensure_recurring_tables();
        $task = db_one('SELECT * FROM tasks WHERE id = ?', [(string) ($_GET['id'] ?? '')]);
        if (!$task || !can_access_task($task)) {
            json_error('Taak niet gevonden.', 404);
        }
        json_out(task_row_out($task, name_map()));
    }

    case 'task-save': {
        $user = require_login(true);
        $in = json_input();
        $id = $in['id'] ?? null;
        $title = trim((string) ($in['title'] ?? ''));
        if ($title === '') {
            json_error('Geef een titel op.');
        }
        ensure_task_columns();
        $allDay = !empty($in['all_day']) ? 1 : 0;
        $category = ($c = trim(mb_substr((string) ($in['category'] ?? ''), 0, 100))) !== '' ? $c : null;
        $starts = local_to_utc((string) ($in['starts_at'] ?? ''));
        $ends = local_to_utc((string) ($in['ends_at'] ?? ''));
        if ($ends <= $starts) {
            json_error('Het einde moet na de start liggen.');
        }
        $status = in_array($in['status'] ?? 'planned', ['planned', 'in_progress', 'done'], true) ? $in['status'] : 'planned';
        $assigneeIds = clean_assignee_ids($in);
        $assignee = $assigneeIds[0] ?? null;
        $address = $in['address'] ?: null;
        $lat = isset($in['latitude']) && $in['latitude'] !== null ? (float) $in['latitude'] : null;
        $lng = isset($in['longitude']) && $in['longitude'] !== null ? (float) $in['longitude'] : null;
        $mapPoints = clean_map_points($in['map_points'] ?? null);
        if ($mapPoints !== null) { $first = json_decode($mapPoints, true)[0]; $lat = $first['lat']; $lng = $first['lng']; }
        $needsConfirm = !empty($in['requires_confirmation']);
        if (is_planner()) {
            // 1.8.38: niet toewijzen aan iemand die afwezig is.
            // 1.9.2: afwezigheid per medewerker op diens eigen uren controleren.
            $assigneeTimes = clean_assignee_times($in, $assigneeIds, $allDay === 1);
            foreach ($assigneeIds as $aid) {
                [$cs, $ce] = $assigneeTimes[$aid] ?? [$starts, $ends];
                assert_assignees_available([$aid], $cs, $ce);
            }
        }

        if ($id) {
            $task = db_one('SELECT * FROM tasks WHERE id = ?', [$id]);
            if (!$task || !can_access_task($task)) {
                json_error('Taak niet gevonden.', 404);
            }
            if (!is_planner()) {
                // Medewerkers passen enkel de status van hun eigen taak aan.
                db_run('UPDATE tasks SET status = ? WHERE id = ?', [$status, $id]);
                if ($status === 'done') avant_on_task_done($task, $user);
                json_out(['ok' => true]);
            }
            db_run('UPDATE tasks SET all_day = ? WHERE id = ?', [$allDay, $id]);
            if (array_key_exists('category', $in)) db_run('UPDATE tasks SET category = ? WHERE id = ?', [$category, $id]);
            if (array_key_exists('map_points', $in)) db_run('UPDATE tasks SET map_points = ? WHERE id = ?', [$mapPoints, $id]);
            db_run(
                'UPDATE tasks SET title = ?, description = ?, starts_at = ?, ends_at = ?, status = ?, address = ?, latitude = ?, longitude = ?, assignee_id = ? WHERE id = ?',
                [$title, (string) ($in['description'] ?? ''), $starts, $ends, $status, $address, $lat, $lng, $assignee, $id]
            );
            // 1.10.9: planner ("ingepland door") enkel aanpassen als er bewust iets gekozen is.
            if (array_key_exists('created_by', $in) && ($pid = valid_planner_id($in['created_by']))) {
                db_run('UPDATE tasks SET created_by = ? WHERE id = ?', [$pid, $id]);
            }
            if ($status === 'done') avant_on_task_done($task, $user);
            $oldIds = task_assignee_ids($task);
            $added = set_task_assignees((string) $id, $assigneeIds);
            set_task_assignee_times((string) $id, $assigneeTimes ?? []);
            apply_task_confirmation_mode((string) $id, $needsConfirm, (string) $user['id'], (int) ($task['requires_confirmation'] ?? 1) === 1);
            foreach (array_diff($oldIds, $assigneeIds) as $gone) {
                // Taak ging naar iemand anders: uit de wachtrij van de vorige medewerker halen.
                unqueue_task((string) $id, (string) $gone);
            }
            if ($added) {
                $fresh = db_one('SELECT * FROM tasks WHERE id = ?', [$id]);
                foreach ($added as $uid) {
                    notify_assignment($fresh, db_one('SELECT id, email, full_name FROM users WHERE id = ?', [$uid]));
                }
                if ($fresh) {
                    notif_task_created($fresh, $user['id']);
                }
            }
            json_out(['ok' => true, 'id' => $id]);
        }

        require_planner(true);
        $newId = uuid();
        db_run(
            'INSERT INTO tasks (id, title, description, starts_at, ends_at, status, address, latitude, longitude, assignee_id, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
            [$newId, $title, (string) ($in['description'] ?? ''), $starts, $ends, $status, $address, $lat, $lng, $assignee, $user['id']]
        );
        db_run('UPDATE tasks SET all_day = ? WHERE id = ?', [$allDay, $newId]);
        db_run('UPDATE tasks SET category = ? WHERE id = ?', [$category, $newId]);
        db_run('UPDATE tasks SET map_points = ? WHERE id = ?', [$mapPoints, $newId]);
        set_task_assignees($newId, $assigneeIds);
        set_task_assignee_times($newId, $assigneeTimes ?? []);
        apply_task_confirmation_mode($newId, $needsConfirm, (string) $user['id'], null);
        $fresh = db_one('SELECT * FROM tasks WHERE id = ?', [$newId]);
        foreach ($assigneeIds as $uid) {
            notify_assignment($fresh, db_one('SELECT id, email, full_name FROM users WHERE id = ?', [$uid]));
        }
        if ($fresh) {
            notif_task_created($fresh, $user['id']);
            telegram_group_event('task_new', telegram_task_line($fresh));
        }
        if (!empty($in['from_todo_id'])) {
            link_todo_to_task((string) $in['from_todo_id'], $newId, $user, $assigneeIds, $starts);
        }
        json_out(['ok' => true, 'id' => $newId]);
    }

    case 'task-delete': {
        require_planner(true);
        $in = json_input();
        foreach (db_all('SELECT * FROM task_photos WHERE task_id = ?', [(string) ($in['id'] ?? '')]) as $photo) {
            media_trash_file((string) $photo['storage_path'], 'task_photos', $photo);
        }
        db_run('DELETE FROM tasks WHERE id = ?', [(string) ($in['id'] ?? '')]);
        json_out(['ok' => true]);
    }

    case 'task-status': {
        $user = require_login(true);
        $in = json_input();
        $task = db_one('SELECT * FROM tasks WHERE id = ?', [(string) ($in['id'] ?? '')]);
        if (!$task || !can_access_task($task)) {
            json_error('Taak niet gevonden.', 404);
        }
        $status = in_array($in['status'] ?? '', ['planned', 'in_progress', 'done'], true) ? $in['status'] : null;
        if ($status === null) {
            json_error('Onbekende status.');
        }
        if ($status === 'done' && !is_planner() && $task['confirmed_at'] === null) {
            $conf = task_assignee_confirmations($task);
            if (array_key_exists((string) $user['id'], $conf) && !$conf[(string) $user['id']]) {
                json_error('Bevestig de taak eerst voordat je ze afrondt.');
            }
        }
        db_run('UPDATE tasks SET status = ? WHERE id = ?', [$status, $task['id']]);
        if ($status === 'done') avant_on_task_done($task, $user);
        if ($status === 'done' && $task['status'] !== 'done') {
            telegram_group_event('done', telegram_task_line($task, (string) $user['full_name']));
        }
        json_out(['ok' => true]);
    }

    case 'overdue': {
        require_login(true);
        avant_service_tasks_rollover();
        ensure_account_columns();
        $tz = app_timezone();
        $todayLocal = (new DateTimeImmutable('today', $tz));
        $todayUtc = $todayLocal->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
        $fromUtc = $todayLocal->modify('-60 days')->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
        $where = ["status <> 'done'", 'starts_at < ?', 'starts_at >= ?'];
        $params = [$todayUtc, $fromUtc];
        if (!is_planner()) {
            $where[] = task_owned_sql();
            $params[] = user_id();
            $params[] = user_id();
        }
        $rows = db_all('SELECT * FROM tasks WHERE ' . implode(' AND ', $where) . ' ORDER BY starts_at', $params);
        $names = name_map();
        $seen = db_one('SELECT overdue_seen_at FROM users WHERE id = ?', [user_id()])['overdue_seen_at'] ?? null;
        // Een taak wordt achterstallig op de dag na de startdag (lokale middernacht).
        $out = array_map(static function (array $t) use ($names, $seen, $tz): array {
            $r = task_row_out($t, $names);
            $start = (new DateTimeImmutable((string) $t['starts_at'], new DateTimeZone('UTC')))->setTimezone($tz);
            $becameOverdue = $start->setTime(0, 0)->modify('+1 day')->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
            $r['is_new'] = $seen === null || $becameOverdue > $seen;
            return $r;
        }, $rows);
        json_out($out);
    }

    case 'overdue-seen': {
        require_login(true);
        ensure_account_columns();
        db_run('UPDATE users SET overdue_seen_at = UTC_TIMESTAMP() WHERE id = ?', [user_id()]);
        json_out(['ok' => true]);
    }

    case 'task-move': {
        require_planner(true);
        $in = json_input();
        $task = db_one('SELECT * FROM tasks WHERE id = ?', [(string) ($in['id'] ?? '')]);
        if (!$task) {
            json_error('Taak niet gevonden.', 404);
        }
        $tz = app_timezone();
        $days = (int) ($in['days'] ?? 0); // 0 = vandaag, 1 = morgen
        if (!empty($in['date'])) {
            $pick = DateTimeImmutable::createFromFormat('!Y-m-d', (string) $in['date'], $tz);
            if (!$pick) json_error('Ongeldige datum.');
            $days = (int) round(($pick->getTimestamp() - (new DateTimeImmutable('today', $tz))->getTimestamp()) / 86400);
        }
        if ($days < 0 || $days > 366) {
            json_error('Kies vandaag of een latere datum.');
        }
        $utc = new DateTimeZone('UTC');
        $start = (new DateTimeImmutable((string) $task['starts_at'], $utc))->setTimezone($tz);
        $end = new DateTimeImmutable((string) $task['ends_at'], $utc);
        $dur = $end->getTimestamp() - $start->getTimestamp();
        $target = (new DateTimeImmutable('today', $tz))->modify('+' . $days . ' days');
        $newStart = $target->setTime((int) $start->format('H'), (int) $start->format('i'));
        $newEnd = $newStart->modify('+' . max(0, $dur) . ' seconds');
        assert_assignees_available(task_assignee_ids($task), $newStart->setTimezone($utc)->format('Y-m-d H:i:s'), $newEnd->setTimezone($utc)->format('Y-m-d H:i:s'));
        db_run('UPDATE tasks SET starts_at = ?, ends_at = ? WHERE id = ?', [
            $newStart->setTimezone($utc)->format('Y-m-d H:i:s'),
            $newEnd->setTimezone($utc)->format('Y-m-d H:i:s'),
            $task['id'],
        ]);
        json_out(['ok' => true]);
    }

    case 'task-confirm': {
        $user = require_login(true);
        $in = json_input();
        $task = db_one('SELECT * FROM tasks WHERE id = ?', [(string) ($in['id'] ?? '')]);
        if (!$task || !can_access_task($task)) {
            json_error('Taak niet gevonden.', 404);
        }
        if ($task['confirmed_at'] !== null) {
            json_out(['ok' => true, 'all' => true]);
        }
        $all = confirm_task_assignee($task, (string) $user['id']);
        if ($all) {
            unqueue_task((string) $task['id']);
        } else {
            db_run('DELETE FROM notification_queue WHERE task_id = ? AND user_id = ?', [$task['id'], $user['id']]);
        }
        notify_confirmation($task, $user);
        notif_task_confirmed($task, $user['id']);
        telegram_group_event('confirm', telegram_task_line($task, (string) $user['full_name']));
        json_out(['ok' => true]);
    }

    case 'templates': {
        require_planner(true);
        require_once __DIR__ . '/includes/templates.php';
        $out = [];
        foreach (task_templates_all() as $t) {
            if ($t['hidden']) continue;
            $out[] = ['title' => $t['title'], 'description' => $t['description']];
            if (count($out) >= 50) break;
        }
        json_out($out);
    }

    case 'admin-templates': {
        require_admin(true);
        require_once __DIR__ . '/includes/templates.php';
        json_out(task_templates_all());
    }

    case 'admin-template-item-save': {
        require_admin(true);
        require_once __DIR__ . '/includes/templates.php';
        $in = json_input();
        $title = trim((string) ($in['title'] ?? ''));
        $desc = trim((string) ($in['description'] ?? ''));
        $oldKey = (string) ($in['key'] ?? '');
        if ($title === '') json_error('Vul een titel in.');
        if (mb_strlen($title) > 255) json_error('De titel is te lang.');
        $newKey = template_key($title);
        $old = $oldKey !== '' ? db_one('SELECT * FROM task_templates WHERE title_key = ?', [$oldKey]) : null;
        if ($oldKey !== '' && $oldKey !== $newKey) {
            // Oude spelling niet meer voorstellen; vlaggen meenemen.
            task_template_upsert($oldKey, ['hidden' => 1]);
        }
        task_template_upsert($newKey, [
            'title' => $title, 'description' => $desc, 'hidden' => 0,
            'pinned' => (int) (bool) ($old['pinned'] ?? false),
            'manual' => (int) ($oldKey === '' || !empty($old['manual'])),
        ]);
        json_out(['ok' => true]);
    }

    case 'admin-template-item-toggle': {
        require_admin(true);
        require_once __DIR__ . '/includes/templates.php';
        $in = json_input();
        $key = (string) ($in['key'] ?? '');
        $field = (string) ($in['field'] ?? '');
        if ($key === '' || !in_array($field, ['pinned', 'hidden'], true)) json_error('Ongeldige aanvraag.');
        $title = trim((string) ($in['title'] ?? ''));
        $fields = [$field => (int) (bool) ($in['value'] ?? false)];
        if (!db_one('SELECT id FROM task_templates WHERE title_key = ?', [$key])) {
            $fields['title'] = $title !== '' ? $title : $key;
            $fields['description'] = (string) ($in['description'] ?? '');
        }
        task_template_upsert($key, $fields);
        json_out(['ok' => true]);
    }

    case 'admin-template-item-delete': {
        require_admin(true);
        require_once __DIR__ . '/includes/templates.php';
        ensure_task_template_table();
        $in = json_input();
        db_run('DELETE FROM task_templates WHERE title_key = ? AND manual = 1', [(string) ($in['key'] ?? '')]);
        json_out(['ok' => true]);
    }

    /* ---------- Mensen ---------- */
    case 'planners': {
        require_planner(true);
        json_out(planner_list());
    }

    case 'profiles': {
        require_login(true);
        json_out(db_all("SELECT id, full_name, email, phone FROM users WHERE deactivated_at IS NULL AND id NOT IN (SELECT user_id FROM user_roles WHERE role = 'admin') ORDER BY full_name"));
    }

    /* ---------- Foto's ---------- */
    case 'photos': {
        require_login(true);
        $taskId = (string) ($_GET['task'] ?? '');
        $task = db_one('SELECT * FROM tasks WHERE id = ?', [$taskId]);
        if (!$task || !can_access_task($task)) {
            json_error('Taak niet gevonden.', 404);
        }
        $rows = db_all('SELECT id, uploaded_by FROM task_photos WHERE task_id = ? ORDER BY created_at DESC', [$taskId]);
        json_out(array_map(static fn(array $p): array => [
            'id' => $p['id'],
            'url' => '/photo.php?id=' . $p['id'],
            'can_delete' => is_planner() || $p['uploaded_by'] === user_id(),
        ], $rows));
    }

    case 'photo-upload': {
        $user = require_login(true);
        // 1.10.13: te grote upload → PHP gooit POST én FILES weg; geef dan een duidelijke melding.
        if (empty($_POST) && empty($_FILES) && (int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > 0) {
            json_error('De foto is te groot voor de server (max. ' . ini_get('post_max_size') . '). Herlaad de pagina en probeer opnieuw.', 413);
        }
        $taskId = (string) ($_POST['task'] ?? '');
        $task = db_one('SELECT * FROM tasks WHERE id = ?', [$taskId]);
        if (!$task || !can_access_task($task)) {
            json_error('Taak niet gevonden.', 404);
        }
        $upErr = (int) ($_FILES['photo']['error'] ?? UPLOAD_ERR_NO_FILE);
        if ($upErr !== UPLOAD_ERR_OK) {
            [$msg, $code] = match ($upErr) {
                UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE => ['De foto is te groot voor de server (max. ' . ini_get('upload_max_filesize') . ').', 413],
                UPLOAD_ERR_PARTIAL => ['De foto kwam maar half aan. Controleer je verbinding en probeer opnieuw.', 400],
                UPLOAD_ERR_NO_FILE => ['Geen bestand ontvangen.', 400],
                UPLOAD_ERR_NO_TMP_DIR, UPLOAD_ERR_CANT_WRITE => ['De server kon de foto niet tijdelijk opslaan. Meld dit aan de beheerder.', 500],
                default => ['Uploaden mislukte (code ' . $upErr . ').', 400],
            };
            json_error($msg, $code);
        }
        if (empty($_FILES['photo']['tmp_name'])) {
            json_error('Geen bestand ontvangen.');
        }
        $file = $_FILES['photo'];
        if ((int) $file['size'] > 15 * 1024 * 1024) {
            json_error('Het bestand is groter dan 15 MB.');
        }
        $info = @getimagesize((string) $file['tmp_name']);
        if ($info === false) {
            json_error('Dit fotoformaat wordt niet herkend (bv. HEIC). Kies een JPG- of PNG-foto, of zet op iPhone Instellingen › Camera › Formaten op "Meest compatibel".');
        }
        $ext = match ($info['mime']) {
            'image/png' => 'png',
            'image/webp' => 'webp',
            'image/gif' => 'gif',
            default => 'jpg',
        };
        $dir = rtrim((string) config('uploads_dir', APP_ROOT . '/storage/uploads'), '/') . '/' . $taskId;
        if (!is_dir($dir) && !mkdir($dir, 0775, true) && !is_dir($dir)) {
            json_error('De map voor foto\'s kon niet aangemaakt worden.', 500);
        }
        $id = uuid();
        $path = $taskId . '/' . $id . '.' . $ext;
        if (!move_uploaded_file((string) $file['tmp_name'], $dir . '/' . $id . '.' . $ext)) {
            json_error('Opslaan van de foto mislukte.', 500);
        }
        db_run('INSERT INTO task_photos (id, task_id, storage_path, uploaded_by) VALUES (?,?,?,?)', [$id, $taskId, $path, $user['id']]);
        json_out(['ok' => true, 'id' => $id, 'url' => '/photo.php?id=' . $id]);
    }

    case 'photo-delete': {
        require_login(true);
        $in = json_input();
        $photo = db_one('SELECT p.*, t.assignee_id FROM task_photos p JOIN tasks t ON t.id = p.task_id WHERE p.id = ?', [(string) ($in['id'] ?? '')]);
        if (!$photo) {
            json_error('Foto niet gevonden.', 404);
        }
        if (!is_planner() && $photo['uploaded_by'] !== user_id()) {
            json_error('Je mag deze foto niet verwijderen.', 403);
        }
        $row = db_one('SELECT * FROM task_photos WHERE id = ?', [$photo['id']]) ?? [];
        media_trash_file((string) $photo['storage_path'], 'task_photos', $row);
        db_run('DELETE FROM task_photos WHERE id = ?', [$photo['id']]);
        json_out(['ok' => true]);
    }

    /* ---------- Herinneringen ---------- */
    case 'reminder-last': {
        require_login(true);
        require_once __DIR__ . '/includes/reminders.php';
        ensure_reminder_tables();
        $row = db_one('SELECT id, channel, email_ok, push_ok, note, created_at FROM task_reminders WHERE task_id = ? ORDER BY created_at DESC LIMIT 1', [(string) ($_GET['task'] ?? '')]);
        if ($row) {
            $row['created_at'] = utc_to_iso($row['created_at']);
            $row['email_ok'] = (bool) $row['email_ok'];
            $row['push_ok'] = (bool) $row['push_ok'];
        }
        json_out($row);
    }

    case 'reminder-send': {
        $user = require_planner(true);
        require_once __DIR__ . '/includes/reminders.php';
        $in = json_input();
        $task = db_one('SELECT * FROM tasks WHERE id = ?', [(string) ($in['taskId'] ?? '')]);
        if (!$task) json_error('Taak niet gevonden.', 404);
        try {
            json_out(send_task_reminder($task, (string) ($in['channel'] ?? 'both'), $user));
        } catch (RuntimeException $e) {
            json_error($e->getMessage(), $e->getCode() ?: 400);
        }
    }

    case 'reminder-bulk': {
        $user = require_planner(true);
        require_once __DIR__ . '/includes/reminders.php';
        $in = json_input();
        $channel = (string) ($in['channel'] ?? 'both');
        $ids = array_slice(array_map('strval', (array) ($in['taskIds'] ?? [])), 0, 100);
        $results = [];
        foreach ($ids as $id) {
            $task = db_one('SELECT * FROM tasks WHERE id = ?', [$id]);
            if (!$task) continue;
            try {
                $results[$id] = send_task_reminder($task, $channel, $user);
            } catch (RuntimeException $e) {
                $results[$id] = ['ok' => false, 'skipped' => true, 'note' => $e->getMessage()];
            }
        }
        json_out($results);
    }

    case 'reminder-overview': {
        require_planner(true);
        require_once __DIR__ . '/includes/reminders.php';
        $in = json_input();
        json_out(['channels' => reminder_channels(), 'last' => (object) last_reminders((array) ($in['taskIds'] ?? []))]);
    }

    /* ---------- Pushtoestellen ---------- */
    case 'push-device-delete': {
        require_planner(true);
        $in = json_input();
        $id = (string) ($in['id'] ?? '');
        if ($id === '') {
            json_error('Geen toestel opgegeven.');
        }
        db_run('DELETE FROM push_subscriptions WHERE id = ?', [$id]);
        json_out(['ok' => true]);
    }

    case 'push-status': {
        $user = require_login(true);
        $ua = (string) ($_GET['ua'] ?? '');
        $row = db_one('SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id = ? AND user_agent = ?', [$user['id'], $ua]);
        json_out(['registered' => ((int) ($row['n'] ?? 0)) > 0]);
    }

    case 'push-register': {
        $user = require_login(true);
        $in = json_input();
        $token = (string) ($in['token'] ?? '');
        if ($token === '') {
            json_error('Geen token ontvangen.');
        }
        db_run(
            'INSERT INTO push_subscriptions (id, user_id, token, user_agent) VALUES (?,?,?,?)
             ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), user_agent = VALUES(user_agent), last_seen_at = UTC_TIMESTAMP()',
            [uuid(), $user['id'], $token, (string) ($in['user_agent'] ?? '')]
        );
        // Oude tokens van hetzelfde toestel/browser opruimen: per browser blijft er één over.
        $ua = (string) ($in['user_agent'] ?? '');
        if ($ua !== '') {
            db_run(
                'DELETE FROM push_subscriptions WHERE user_id = ? AND user_agent = ? AND token <> ?',
                [$user['id'], $ua, $token]
            );
        }
        json_out(['ok' => true]);
    }

    /* ---------- Adres zoeken ---------- */
    case 'geocode': {
        require_login(true);
        $q = trim((string) ($_GET['q'] ?? ''));
        if (mb_strlen($q) < 3) {
            json_out(['results' => []]);
        }
        $key = (string) config('maps.server_key', '');
        if ($key === '') {
            json_error('De kaartsleutel voor adres zoeken ontbreekt in config.php.');
        }
        $url = 'https://maps.googleapis.com/maps/api/geocode/json?language=nl&region=BE&address=' . urlencode($q) . '&key=' . urlencode($key);
        $ch = curl_init($url);
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15]);
        $response = curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $data = json_decode((string) $response, true);
        if ($status !== 200 || !is_array($data)) {
            json_error('Adres zoeken lukte niet.', 502);
        }
        if (($data['status'] ?? '') === 'REQUEST_DENIED') {
            json_error('Google weigerde de sleutel voor adres zoeken. Controleer de serversleutel.', 502);
        }
        $results = [];
        foreach (array_slice($data['results'] ?? [], 0, 5) as $r) {
            $results[] = [
                'address' => $r['formatted_address'] ?? '',
                'lat' => $r['geometry']['location']['lat'] ?? null,
                'lng' => $r['geometry']['location']['lng'] ?? null,
            ];
        }
        json_out(['results' => $results]);
    }

    /* ---------- Beheer ---------- */
    case 'admin-users': {
        require_admin(true);
        $roles = [];
        foreach (db_all('SELECT user_id, role FROM user_roles') as $r) {
            $roles[$r['user_id']][] = $r['role'];
        }
        $out = [];
        foreach (db_all('SELECT id, full_name, email, phone, deactivated_at FROM users ORDER BY full_name') as $u) {
            $list = $roles[$u['id']] ?? [];
            $out[] = [
                'id' => $u['id'],
                'fullName' => $u['full_name'] ?? '',
                'email' => $u['email'] ?? '',
                'phone' => $u['phone'] ?? '',
                'role' => in_array('admin', $list, true) ? 'admin' : (in_array('planner', $list, true) ? 'planner' : 'staff'),
                'active' => $u['deactivated_at'] === null,
                'hasTelegram' => telegram_configured() && telegram_user_chat((string) $u['id']) !== '',
            ];
        }
        json_out($out);
    }

    case 'admin-user-save': {
        $me = require_admin(true);
        $in = json_input();
        $userId = (string) ($in['userId'] ?? '');
        $fullName = trim((string) ($in['fullName'] ?? ''));
        $email = mb_strtolower(trim((string) ($in['email'] ?? '')));
        if ($fullName === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            json_error('Vul een naam en een geldig e-mailadres in.');
        }
        if ($userId === '') {
            $password = (string) ($in['password'] ?? '');
            if (strlen($password) < 8) {
                json_error('Kies een wachtwoord van minstens 8 tekens.');
            }
            if (db_one('SELECT id FROM users WHERE email = ?', [$email])) {
                json_error('Dit e-mailadres bestaat al.');
            }
            $role = in_array($in['role'] ?? 'staff', ['admin', 'planner', 'staff'], true) ? $in['role'] : 'staff';
            $newUserId = create_user($email, $password, $fullName, $role, (string) ($in['phone'] ?? ''));
            json_out(['ok' => true, 'id' => $newUserId]);
        }
        $existing = db_one('SELECT id FROM users WHERE email = ? AND id <> ?', [$email, $userId]);
        if ($existing) {
            json_error('Dit e-mailadres is al in gebruik.');
        }
        db_run('UPDATE users SET full_name = ?, email = ?, phone = ? WHERE id = ?', [$fullName, $email, ($in['phone'] ?? '') ?: null, $userId]);
        json_out(['ok' => true]);
    }

    case 'admin-user-role': {
        $me = require_admin(true);
        $in = json_input();
        $userId = (string) ($in['userId'] ?? '');
        $role = in_array($in['role'] ?? '', ['admin', 'planner', 'staff'], true) ? $in['role'] : null;
        if ($role === null) {
            json_error('Onbekende rol.');
        }
        if ($userId === $me['id'] && $role !== 'admin') {
            json_error('Je kunt je eigen beheerdersrol niet afnemen.');
        }
        $current = db_all('SELECT role FROM user_roles WHERE user_id = ?', [$userId]);
        $isAdmin = in_array('admin', array_column($current, 'role'), true);
        if ($role !== 'admin' && $isAdmin && count_admins() <= 1) {
            json_error('Er moet minstens één beheerder blijven.');
        }
        db_run('DELETE FROM user_roles WHERE user_id = ?', [$userId]);
        db_run('INSERT INTO user_roles (id, user_id, role) VALUES (?,?,?)', [uuid(), $userId, $role]);
        json_out(['ok' => true]);
    }

    case 'account-profile': {
        $me = require_login(true);
        $in = json_input();
        $name = trim((string) ($in['full_name'] ?? ''));
        $phone = trim((string) ($in['phone'] ?? ''));
        $email = mb_strtolower(trim((string) ($in['email'] ?? '')));
        if ($name === '' || mb_strlen($name) > 255) json_error('Vul je naam in (max. 255 tekens).');
        if (mb_strlen($phone) > 64) json_error('Telefoonnummer is te lang.');
        if (!filter_var($email, FILTER_VALIDATE_EMAIL) || mb_strlen($email) > 255) json_error('Vul een geldig e-mailadres in.');
        if ($email !== mb_strtolower((string) $me['email'])) {
            $row = db_one('SELECT password_hash FROM users WHERE id = ?', [$me['id']]);
            if (!$row || !password_verify((string) ($in['current_password'] ?? ''), (string) $row['password_hash'])) {
                json_error('Vul je huidige wachtwoord in om je e-mailadres te wijzigen.');
            }
            if (db_one('SELECT id FROM users WHERE LOWER(email) = ? AND id <> ?', [$email, $me['id']])) {
                json_error('Dit e-mailadres is al in gebruik.');
            }
        }
        db_run('UPDATE users SET full_name = ?, phone = ?, email = ? WHERE id = ?', [$name, $phone !== '' ? $phone : null, $email, $me['id']]);
        json_out(['ok' => true]);
    }

    case 'account-password': {
        $me = require_login(true);
        $in = json_input();
        $new = (string) ($in['new_password'] ?? '');
        $row = db_one('SELECT password_hash FROM users WHERE id = ?', [$me['id']]);
        if (!$row || !password_verify((string) ($in['current_password'] ?? ''), (string) $row['password_hash'])) {
            json_error('Je huidige wachtwoord klopt niet.');
        }
        if (strlen($new) < 8) json_error('Kies een nieuw wachtwoord van minstens 8 tekens.');
        if (strlen($new) > 200) json_error('Het wachtwoord is te lang.');
        db_run('UPDATE users SET password_hash = ? WHERE id = ?', [password_hash($new, PASSWORD_DEFAULT), $me['id']]);
        app_tokens_revoke_user((string) $me['id']);
        json_out(['ok' => true]);
    }

    case 'account-prefs': {
        $me = require_login(true);
        ensure_account_columns();
        $in = json_input();
        $prefs = user_prefs((string) $me['id']);
        $changes = isset($in['changes']) && is_array($in['changes']) ? $in['changes'] : [];
        foreach (array_slice($changes, 0, 50) as $c) {
            $k = (string) ($c['kind'] ?? ''); $ch = (string) ($c['channel'] ?? '');
            if (!isset(NOTIFY_KINDS[$k]) || !isset(NOTIFY_CHANNELS[$ch])) json_error('Ongeldige meldingsvoorkeur.');
            if ($ch === 'email' && isset(user_mail_locks((string) $me['id'])[$k])) continue;
            $prefs[$k][$ch] = !empty($c['on']);
        }
        db_run('UPDATE users SET notify_prefs = ? WHERE id = ?', [json_encode($prefs), $me['id']]);
        json_out(['ok' => true, 'prefs' => $prefs]);
    }

    case 'account-cal-prefs': {
        $me = require_login(true);
        ensure_account_columns();
        $in = json_input();
        $prefs = [];
        foreach (['person', 'creator', 'status', 'type', 'category', 'q'] as $k) $prefs[$k] = mb_substr((string) ($in[$k] ?? ''), 0, 2000);
        $prefs['colors'] = !empty($in['colors']);
        $prefs['wide'] = !empty($in['wide']);
        $dc = (string) ($in['dotColor'] ?? '');
        $prefs['dotColor'] = in_array($dc, ['status', 'creator', 'person', 'type'], true) ? $dc : '';
        $st = (string) ($in['style'] ?? '');
        $prefs['style'] = in_array($st, ['quiet', 'panel'], true) ? $st : '';
        $prefs['user_colors'] = clean_cal_colors($in['user_colors'] ?? []);
        db_run('UPDATE users SET cal_prefs = ? WHERE id = ?', [json_encode($prefs), $me['id']]);
        json_out(['ok' => true]);
    }

    case 'user-cal-color': {
        require_planner(true);
        ensure_account_columns();
        $in = json_input();
        $color = (string) ($in['color'] ?? '');
        if ($color !== '' && !preg_match('/^#[0-9a-fA-F]{6}$/', $color)) json_error('Ongeldige kleur.');
        db_run('UPDATE users SET cal_color = ? WHERE id = ?', [$color === '' ? null : $color, (string) ($in['id'] ?? '')]);
        json_out(['ok' => true]);
    }

    case 'account-telegram': {
        $me = require_login(true);
        ensure_account_columns();
        $chat = trim((string) (json_input()['chat_id'] ?? ''));
        if ($chat !== '' && !preg_match('/^-?\d{3,20}$/', $chat)) json_error('Een chat-ID bestaat enkel uit cijfers (eventueel met een minteken).');
        db_run('UPDATE users SET telegram_chat_id = ? WHERE id = ?', [$chat !== '' ? $chat : null, $me['id']]);
        json_out(['ok' => true]);
    }

    case 'account-telegram-link-check': {
        $me = require_login(true);
        ensure_account_columns();
        $err = null;
        $chat = telegram_find_link_chat((string) $me['id'], $err);
        if ($chat === null) {
            if ($err) json_error($err);
            json_out(['ok' => true, 'linked' => false]);
        }
        db_run('UPDATE users SET telegram_chat_id = ? WHERE id = ?', [$chat, $me['id']]);
        telegram_send($chat, '✅ Je Telegram is gekoppeld aan <b>' . tg_escape(app_settings()['company_name']) . '</b>, ' . tg_escape((string) $me['full_name']) . '.');
        json_out(['ok' => true, 'linked' => true, 'chat_id' => $chat]);
    }

    case 'account-calendar-reset': {
        $me = require_login(true);
        calendar_token((string) $me['id'], true);
        json_out(['ok' => true, 'url' => calendar_feed_url((string) $me['id'])]);
    }

    case 'account-calendar-mail': {
        $me = require_login(true);
        $to = trim((string) ($me['email'] ?? ''));
        if ($to === '') json_out(['error' => 'Je hebt geen e-mailadres ingevuld.'], 422);
        $url = calendar_feed_url((string) $me['id']);
        $body = "Hallo,\n\nDit is je persoonlijke agendalink voor Werkplanning:\n\n" . $url
            . "\n\nOpen Google Agenda op een computer > Andere agenda's > + > Via URL en plak deze link. Daarna verschijnen je taken vanzelf ook in de Google Agenda-app op je gsm.\n\nHoud deze link geheim.";
        $err = null;
        if (!send_mail($to, (string) ($me['full_name'] ?? ''), 'Je agendalink voor Google Agenda', $body, $err)) {
            json_out(['error' => 'Mail versturen mislukt: ' . ($err ?: 'onbekende fout')], 500);
        }
        json_out(['ok' => true]);
    }

    case 'account-telegram-test': {
        $me = require_login(true);
        ensure_account_columns();
        $row = db_one('SELECT telegram_chat_id FROM users WHERE id = ?', [$me['id']]);
        $err = null;
        if (!telegram_send((string) ($row['telegram_chat_id'] ?? ''), '👋 Hallo ' . tg_escape((string) $me['full_name']) . ', je Telegram is gekoppeld aan <b>' . tg_escape(app_settings()['company_name']) . '</b>.', $err)) {
            json_error(($err ?: 'Testbericht niet verstuurd.') . ' Stuur eerst zelf een bericht naar de bot.');
        }
        json_out(['ok' => true]);
    }

    case 'admin-user-password': {
        require_admin(true);
        $in = json_input();
        $password = (string) ($in['password'] ?? '');
        if (strlen($password) < 8) {
            json_error('Kies een wachtwoord van minstens 8 tekens.');
        }
        db_run('UPDATE users SET password_hash = ? WHERE id = ?', [password_hash($password, PASSWORD_DEFAULT), (string) ($in['userId'] ?? '')]);
        app_tokens_revoke_user((string) ($in['userId'] ?? ''));
        json_out(['ok' => true]);
    }

    case 'admin-user-send-password': {
        require_admin(true);
        $in = json_input();
        $uid = (string) ($in['userId'] ?? '');
        $u = db_one('SELECT id, email, full_name FROM users WHERE id = ?', [$uid]);
        if (!$u) json_error('Gebruiker niet gevonden.', 404);
        $wantMail = !empty($in['email']);
        $wantTg = !empty($in['telegram']);
        if (!$wantMail && !$wantTg) json_error('Kies minstens één kanaal.');
        $words = ['Kasteel', 'Hoeve', 'Tuin', 'Schuur', 'Akker', 'Molen', 'Brug', 'Toren'];
        $abc = 'abcdefghjkmnpqrstuvwxyz';
        $password = $words[random_int(0, count($words) - 1)] . '-' . random_int(1000, 9999) . '-' . $abc[random_int(0, 22)] . $abc[random_int(0, 22)];
        db_run('UPDATE users SET password_hash = ? WHERE id = ?', [password_hash($password, PASSWORD_DEFAULT), $uid]);
        try { db_run('DELETE FROM remember_tokens WHERE user_id = ?', [$uid]); } catch (Throwable) {}
        $company = (string) (app_settings()['company_name'] ?? 'Werkplanning');
        $link = base_url('/?page=login');
        $result = [];
        if ($wantMail) {
            $err = null;
            $body = "Hallo " . $u['full_name'] . ",\n\nEr is een nieuw wachtwoord voor je aangemaakt bij " . $company . ".\n\nE-mailadres: " . $u['email'] . "\nWachtwoord: " . $password . "\n\nAanmelden: " . $link . "\n\nWijzig dit wachtwoord na het aanmelden via \"Mijn account\".";
            $ok = (string) $u['email'] !== '' && send_mail((string) $u['email'], (string) $u['full_name'], 'Je nieuwe wachtwoord', $body, $err, ['recipient_id' => $uid]);
            $result['email'] = ['ok' => $ok, 'error' => $ok ? null : ($err ?: 'Geen e-mailadres.')];
        }
        if ($wantTg) {
            $chat = telegram_user_chat($uid);
            $err = null;
            $ok = $chat !== '' && telegram_send($chat, "🔑 <b>Nieuw wachtwoord</b>\nE-mail: " . tg_escape((string) $u['email']) . "\nWachtwoord: <code>" . tg_escape($password) . "</code>\n" . tg_escape($link) . "\nWijzig het daarna via Mijn account.", $err);
            $result['telegram'] = ['ok' => $ok, 'error' => $ok ? null : ($err ?: 'Telegram niet gekoppeld.')];
        }
        $any = false;
        foreach ($result as $r) { if ($r['ok']) $any = true; }
        json_out(['ok' => true, 'result' => $result, 'password' => $any ? null : $password]);
    }

    case 'user-mail-prefs-get': {
        require_admin(true);
        $uid = (string) (json_input()['userId'] ?? '');
        $u = db_one('SELECT id, full_name FROM users WHERE id = ?', [$uid]);
        if (!$u) json_error('Gebruiker niet gevonden.', 404);
        $planner = (bool) db_one("SELECT 1 FROM user_roles WHERE user_id = ? AND role IN ('admin','planner')", [$uid]);
        $prefs = user_prefs($uid); $locks = user_mail_locks($uid);
        $kinds = [];
        foreach (NOTIFY_KINDS as $k => $def) {
            if (!notify_kind_visible($def['who'], $uid, $planner)) continue;
            $kinds[] = ['kind' => $k, 'label' => $def['label'], 'own' => !empty($prefs[$k]['email']), 'lock' => $locks[$k] ?? ''];
        }
        json_out(['name' => $u['full_name'], 'kinds' => $kinds]);
    }

    case 'user-mail-prefs-save': {
        require_admin(true);
        ensure_account_columns();
        $in = json_input();
        $uid = (string) ($in['userId'] ?? '');
        if (!db_one('SELECT id FROM users WHERE id = ?', [$uid])) json_error('Gebruiker niet gevonden.', 404);
        $locks = clean_mail_locks($in['locks'] ?? []);
        db_run('UPDATE users SET notify_admin = ? WHERE id = ?', [$locks ? json_encode($locks) : null, $uid]);
        json_out(['ok' => true]);
    }

    case 'admin-user-message': {
        require_admin(true);
        $in = json_input();
        $uid = (string) ($in['userId'] ?? '');
        $u = db_one('SELECT id, email, full_name FROM users WHERE id = ?', [$uid]);
        if (!$u) json_error('Gebruiker niet gevonden.', 404);
        $subject = trim((string) ($in['subject'] ?? ''));
        $text = trim((string) ($in['message'] ?? ''));
        if ($text === '') json_error('Schrijf eerst een bericht.');
        if (mb_strlen($text) > 3500) json_error('Het bericht is te lang (max. 3500 tekens).');
        $wantMail = !empty($in['email']);
        $wantTg = !empty($in['telegram']);
        if (!$wantMail && !$wantTg) json_error('Kies minstens één kanaal.');
        if ($subject === '') $subject = 'Bericht van ' . (string) (app_settings()['company_name'] ?? 'Werkplanning');
        $result = [];
        if ($wantMail) {
            $err = null;
            $ok = (string) $u['email'] !== '' && send_mail((string) $u['email'], (string) $u['full_name'], $subject, $text, $err, ['recipient_id' => $uid]);
            $result['email'] = ['ok' => $ok, 'error' => $ok ? null : ($err ?: 'Geen e-mailadres.')];
        }
        if ($wantTg) {
            $chat = telegram_user_chat($uid);
            $err = null;
            $ok = $chat !== '' && telegram_send($chat, '<b>' . tg_escape($subject) . "</b>\n" . tg_escape($text), $err);
            $result['telegram'] = ['ok' => $ok, 'error' => $ok ? null : ($err ?: 'Telegram niet gekoppeld.')];
        }
        json_out(['ok' => true, 'result' => $result]);
    }

    case 'admin-user-active': {
        $me = require_admin(true);
        $in = json_input();
        $userId = (string) ($in['userId'] ?? '');
        $active = (bool) ($in['active'] ?? true);
        if ($userId === $me['id'] && !$active) {
            json_error('Je kunt jezelf niet deactiveren.');
        }
        db_run('UPDATE users SET deactivated_at = ? WHERE id = ?', [$active ? null : gmdate('Y-m-d H:i:s'), $userId]);
        json_out(['ok' => true]);
    }

    case 'admin-user-delete': {
        $me = require_admin(true);
        $in = json_input();
        $userId = (string) ($in['userId'] ?? '');
        if ($userId === $me['id']) {
            json_error('Je kunt jezelf niet verwijderen.');
        }
        $current = db_all('SELECT role FROM user_roles WHERE user_id = ?', [$userId]);
        if (in_array('admin', array_column($current, 'role'), true) && count_admins() <= 1) {
            json_error('Er moet minstens één beheerder blijven.');
        }
        db_run('UPDATE tasks SET assignee_id = NULL WHERE assignee_id = ?', [$userId]);
        db_run('DELETE FROM users WHERE id = ?', [$userId]);
        json_out(['ok' => true]);
    }

    case 'admin-settings-save': {
        $absIn = json_input();
        if (false && is_admin() && array_key_exists('absence_requires_approval', $absIn)) {
            ensure_settings_columns();
            try { db_run('UPDATE app_settings SET absence_requires_approval = ? WHERE id = 1', [!empty($absIn['absence_requires_approval']) ? 1 : 0]); } catch (Throwable) {}
        }
        if (is_admin() && array_key_exists('absence_view_planner', $absIn)) {
            ensure_settings_columns();
            try {
                db_run('UPDATE app_settings SET absence_view_planner = ?, absence_view_staff = ?, absence_view_switch = ? WHERE id = 1', [
                    absence_view_valid((string) $absIn['absence_view_planner']),
                    absence_view_valid((string) ($absIn['absence_view_staff'] ?? 'tabs')),
                    !empty($absIn['absence_view_switch']) ? 1 : 0,
                ]);
            } catch (Throwable) {}
        }
        if (is_admin() && array_key_exists('todo_mobile_style', $absIn)) {
            ensure_settings_columns();
            try { db_run('UPDATE app_settings SET todo_mobile_style = ? WHERE id = 1', [todo_mobile_style_valid((string) $absIn['todo_mobile_style'])]); } catch (Throwable) {}
        }
        if (is_admin() && (array_key_exists('monthly_remind_hours', $absIn) || array_key_exists('mail_tracking', $absIn))) {
            ensure_settings_columns();
            if (array_key_exists('monthly_remind_hours', $absIn)) {
                db_run('UPDATE app_settings SET monthly_remind_hours = ? WHERE id = 1', [monthly_remind_hours_valid($absIn['monthly_remind_hours'])]);
            }
            if (array_key_exists('mail_tracking', $absIn)) {
                db_run('UPDATE app_settings SET mail_tracking = ? WHERE id = 1', [!empty($absIn['mail_tracking']) ? 1 : 0]);
            }
            if (!empty($absIn['_only_reminders'])) json_out(['ok' => true, 'settings' => app_settings(true)]);
        }
        require_admin(true);
        ensure_settings_columns();
        $in = json_input();
        $cur = app_settings(true);
        // Velden die niet meegestuurd zijn, behouden hun bestaande waarde.
        $pick = static fn(string $key, $fallback = null) => array_key_exists($key, $in) ? $in[$key] : ($cur[$key] ?? $fallback);
        $start = (int) $pick('day_start_hour', 7);
        $end = (int) $pick('day_end_hour', 19);
        if ($end <= $start) {
            json_error('Het einduur moet na het beginuur liggen.');
        }
        $senderEmail = trim((string) ($pick('sender_email', '') ?? ''));
        if ($senderEmail !== '' && !filter_var($senderEmail, FILTER_VALIDATE_EMAIL)) {
            json_error('Het afzenderadres is geen geldig e-mailadres.');
        }
        $smtpSecure = (string) $pick('smtp_secure', 'tls');
        if (!in_array($smtpSecure, ['tls', 'ssl', 'none'], true)) {
            $smtpSecure = 'tls';
        }
        $serviceAccount = trim((string) ($pick('firebase_service_account', '') ?? ''));
        if ($serviceAccount !== '') {
            $sa = json_decode($serviceAccount, true);
            if (!is_array($sa) || empty($sa['client_email']) || empty($sa['private_key'])) {
                json_error('Het Firebase service-account is geen geldig JSON-bestand.');
            }
        }
        // Leeg wachtwoord = bestaande wachtwoord behouden.
        $smtpPass = (string) ($pick('smtp_pass', '') ?? '');
        if ($smtpPass === '') {
            $smtpPass = $cur['smtp_pass'] ?? null;
        }
        $strOrNull = static fn($v) => trim((string) ($v ?? '')) !== '' ? trim((string) $v) : null;
        db_run(
            'UPDATE app_settings SET company_name = ?, logo_url = ?, day_start_hour = ?, day_end_hour = ?, default_task_duration_minutes = ?, notify_on_assign = ?, notify_on_confirm = ?, language = ?, timezone = ?, date_format = ?, sender_name = ?, sender_email = ?, maps_browser_key = ?, maps_server_key = ?, firebase_web_api_key = ?, firebase_project_id = ?, firebase_app_id = ?, firebase_vapid_key = ?, firebase_service_account = ?, smtp_host = ?, smtp_port = ?, smtp_secure = ?, smtp_user = ?, smtp_pass = ? WHERE id = 1',
            [
                trim((string) $pick('company_name', 'Werkplanning')) ?: 'Werkplanning',
                $strOrNull($pick('logo_url')),
                $start,
                $end,
                max(15, min(1440, (int) $pick('default_task_duration_minutes', 120))),
                (int) (bool) $pick('notify_on_assign', true),
                (int) (bool) $pick('notify_on_confirm', false),
                (string) $pick('language', 'nl'),
                (string) $pick('timezone', 'Europe/Brussels'),
                (string) $pick('date_format', 'dd-MM-yyyy'),
                trim((string) $pick('sender_name', 'Werkplanning')) ?: 'Werkplanning',
                $senderEmail ?: null,
                $strOrNull($pick('maps_browser_key')),
                $strOrNull($pick('maps_server_key')),
                $strOrNull($pick('firebase_web_api_key')),
                $strOrNull($pick('firebase_project_id')),
                $strOrNull($pick('firebase_app_id')),
                $strOrNull($pick('firebase_vapid_key')),
                $serviceAccount !== '' ? $serviceAccount : null,
                $strOrNull($pick('smtp_host')),
                (int) $pick('smtp_port', 587) ?: null,
                $smtpSecure,
                $strOrNull($pick('smtp_user')),
                $smtpPass,
            ]
        );
        json_out(['ok' => true]);
    }

    case 'admin-test-push': {
        $me = require_admin(true);
        $err = null;
        ob_start();
        try {
            $sent = send_push((string) $me['id'], 'Testmelding', 'Pushmeldingen werken op dit toestel.', [], $err);
        } catch (Throwable $ex) {
            $sent = 0;
            $err = 'Fout bij versturen: ' . $ex->getMessage();
        }
        ob_end_clean();
        if ($sent === 0) {
            json_error($err ?: 'De testmelding is niet verstuurd.');
        }
        json_out(['ok' => true]);
    }

    case 'admin-template-save': {
        require_admin(true);
        $in = json_input();
        db_run(
            'UPDATE email_templates SET subject = ?, body = ?, enabled = ? WHERE `key` = ?',
            [(string) ($in['subject'] ?? ''), (string) ($in['body'] ?? ''), (int) (bool) ($in['enabled'] ?? true), (string) ($in['key'] ?? '')]
        );
        json_out(['ok' => true]);
    }

    case 'admin-test-mail': {
        $me = require_admin(true);
        $err = null;
        $ok = send_mail((string) $me['email'], (string) $me['full_name'], 'Testbericht van ' . app_settings()['company_name'], "Dit is een testbericht.\n\nAls je dit leest, werkt de e-mailinstelling.", $err);
        if (!$ok) {
            json_error($err ?: 'Het testbericht is niet verstuurd.');
        }
        json_out(['ok' => true]);
    }

    case 'admin-telegram-save': {
        require_admin(true);
        ensure_telegram_columns();
        $in = json_input();
        $token = trim((string) ($in['bot_token'] ?? ''));
        if ($token === '') {
            $token = telegram_settings()['bot_token'];
        }
        db_run('UPDATE app_settings SET telegram_bot_token = ?, telegram_group_chat_id = ?, telegram_notify_reports = ?, telegram_notify_confirms = ? WHERE id = 1', [
            $token !== '' ? $token : null,
            trim((string) ($in['group_chat_id'] ?? '')) ?: null,
            !empty($in['notify_reports']) ? 1 : 0,
            !empty($in['notify_confirms']) ? 1 : 0,
        ]);
        if (is_array($in['group'] ?? null)) {
            telegram_group_config_save($in['group']);
        }
        foreach ((array) ($in['users'] ?? []) as $uid => $chat) {
            db_run('UPDATE users SET telegram_chat_id = ? WHERE id = ?', [trim((string) $chat) ?: null, (string) $uid]);
        }
        json_out(['ok' => true]);
    }

    case 'monthly-seen': {
        $me = require_planner(true);
        $in = json_input();
        $m = (string) ($in['month'] ?? '');
        if (!preg_match('/^\d{4}-\d{2}$/', $m)) json_error('Ongeldige maand.');
        ensure_monthly_tables();
        db_run('INSERT INTO monthly_review (user_id, month_key, seen_at) VALUES (?,?,NOW()) ON DUPLICATE KEY UPDATE seen_at = COALESCE(seen_at, NOW())', [$me['id'], $m]);
        json_out(['ok' => true]);
    }

    case 'admin-monthly-test': {
        $me = require_admin(true);
        $in = json_input();
        try {
            $r = monthly_test((string) $me['id'], !empty($in['reminder']));
        } catch (Throwable $e) {
            json_error($e->getMessage());
        }
        json_out(['ok' => true, 'result' => $r]);
    }

    case 'admin-absence-queue': {
        require_admin(true);
        header('Cache-Control: no-store');
        json_out(mail_queue_status());
    }
    case 'admin-absence-queue-flush': {
        require_admin(true);
        if ($method !== 'POST') json_error('POST vereist');
        json_out(['ok' => true, 'sent' => mail_queue_flush()] + mail_queue_status());
    }
    case 'admin-absence-mail-test': {
        $me = require_admin(true);
        $in = json_input();
        try {
            absence_mail_test((string) $me['id'], ($in['kind'] ?? '') === 'weekly' ? 'weekly' : 'digest');
        } catch (Throwable $e) {
            json_error($e->getMessage());
        }
        json_out(['ok' => true, 'email' => (string) $me['email']]);
    }

    case 'admin-telegram-detect': {
        require_admin(true);
        $in = json_input();
        $token = trim((string) ($in['bot_token'] ?? '')) ?: telegram_settings()['bot_token'];
        if ($token === '') json_error('Vul eerst de bot-token in.');
        $chats = telegram_detect_chats($token, $err);
        if ($chats === null) json_error($err ?: 'Kon Telegram niet bereiken.');
        json_out(['chats' => $chats]);
    }

    case 'admin-telegram-test': {
        $me = require_admin(true);
        $in = json_input();
        $chat = trim((string) ($in['chat_id'] ?? '')) ?: telegram_settings()['group_chat_id'];
        $err = null;
        if (!telegram_send($chat, '👋 Testbericht van <b>' . tg_escape(app_settings()['company_name']) . '</b>. Telegram werkt!', $err)) {
            json_error($err ?: 'Testbericht niet verstuurd.');
        }
        json_out(['ok' => true]);
    }

    /* ---------- Berichten & wachtrij ---------- */
    case 'admin-deliveries': {
        require_admin(true);
        delivery_release_stuck();
        $filter = (string) ($_GET['filter'] ?? 'all');
        $pg = delivery_page($filter, trim((string) ($_GET['q'] ?? '')), (int) ($_GET['page'] ?? 1), (int) ($_GET['per'] ?? 25));
        json_out($pg + ['stats' => delivery_stats(), 'cleanup' => cleanup_settings()]);
    }

    case 'admin-delivery-delete': {
        require_admin(true);
        if ($method !== 'POST') json_error('Ongeldige methode.', 405);
        $ids = json_input()['ids'] ?? [];
        json_out(['deleted' => delivery_delete(is_array($ids) ? $ids : [])]);
    }

    case 'admin-delivery-purge': {
        require_admin(true);
        if ($method !== 'POST') json_error('Ongeldige methode.', 405);
        $in = json_input();
        $status = in_array($in['status'] ?? 'all', ['all', 'sent', 'failed'], true) ? (string) $in['status'] : 'all';
        $n = delivery_purge((int) ($in['days'] ?? 180), $status, !empty($in['dry_run']));
        json_out(['count' => $n]);
    }

    case 'admin-cleanup-settings': {
        require_admin(true);
        if ($method !== 'POST') json_error('Ongeldige methode.', 405);
        json_out(['settings' => cleanup_settings_save(json_input())]);
    }

    case 'admin-delivery-retry': {
        require_admin(true);
        $in = json_input();
        $result = delivery_retry((string) ($in['id'] ?? ''));
        if (!$result['ok']) {
            json_error($result['error']);
        }
        json_out(['ok' => true]);
    }

    case 'admin-delivery-retry-all': {
        require_admin(true);
        delivery_release_stuck();
        $ids = db_all("SELECT id FROM delivery_log WHERE status = 'failed' AND attempts < ? ORDER BY created_at ASC LIMIT 25", [DELIVERY_MAX_ATTEMPTS]);
        $ok = 0;
        $failed = 0;
        foreach ($ids as $r) {
            delivery_retry((string) $r['id'])['ok'] ? $ok++ : $failed++;
        }
        json_out(['ok' => $ok, 'failed' => $failed]);
    }

    case 'admin-queue': {
        require_admin(true);
        json_out(queue_list());
    }

    case 'admin-queue-send': {
        require_admin(true);
        $in = json_input();
        $uid = isset($in['userId']) && $in['userId'] !== '' ? (string) $in['userId'] : null;
        json_out(queue_send_now($uid));
    }

    case 'admin-queue-cancel': {
        require_admin(true);
        $in = json_input();
        queue_cancel((string) ($in['id'] ?? ''));
        json_out(['ok' => true]);
    }

    /* ---------- Bijwerken ---------- */
    case 'update-upload': {
        require_admin(true);
        $file = $_FILES['package'] ?? null;
        if (!$file || ($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
            json_error('Kies eerst een zip-bestand.');
        }
        if ((int) $file['size'] > 200 * 1024 * 1024) {
            json_error('Het bestand is te groot (maximaal 200 MB).');
        }
        if (strtolower((string) pathinfo((string) $file['name'], PATHINFO_EXTENSION)) !== 'zip') {
            json_error('Alleen een zip-bestand kan geüpload worden.');
        }
        $jobId = uuid();
        $dir = update_jobs_dir() . '/' . $jobId;
        if (!@mkdir($dir, 0775, true) && !is_dir($dir)) {
            json_error('De map storage/updates kon niet aangemaakt worden. Controleer de schrijfrechten.', 500);
        }
        if (!move_uploaded_file((string) $file['tmp_name'], $dir . '/package.zip')) {
            json_error('Het bestand kon niet bewaard worden.', 500);
        }
        update_state($dir, ['status' => 'wachten', 'step' => 'Geüpload', 'percent' => 2]);
        update_log($dir, 'Pakket ontvangen: ' . basename((string) $file['name']) . ' (' . human_size((int) $file['size']) . ').');
        json_out(['jobId' => $jobId]);
    }

    case 'update-run': {
        require_admin(true);
        $dir = update_job_dir((string) (json_input()['jobId'] ?? ''));
        if ($dir === null) {
            json_error('Deze update is niet gevonden.', 404);
        }
        // Sessie loslaten zodat de voortgang intussen opgevraagd kan worden.
        if (session_status() === PHP_SESSION_ACTIVE) {
            session_write_close();
        }
        ignore_user_abort(true);
        @set_time_limit(600);
        run_update($dir);
        json_out(update_read_state($dir));
    }

    case 'update-status': {
        require_admin(true);
        if (session_status() === PHP_SESSION_ACTIVE) {
            session_write_close();
        }
        $dir = update_job_dir((string) ($_GET['jobId'] ?? ''));
        if ($dir === null) {
            json_error('Deze update is niet gevonden.', 404);
        }
        json_out([
            'state' => update_read_state($dir),
            'log' => update_read_log($dir, (int) ($_GET['from'] ?? 0)),
        ]);
    }

    case 'update-info': {
        require_admin(true);
        json_out(['version' => app_version(), 'backups' => backup_list_full(), 'cleanup' => cleanup_settings()]);
    }

    /* ---------- Back-up & herstel ---------- */
    case 'backup-list': {
        require_admin(true);
        $c = cleanup_settings();
        json_out(['backups' => backup_list_full(), 'retention' => $c['backup_days'], 'cleanup' => $c]);
    }

    case 'backup-delete-many': {
        require_admin(true);
        if ($method !== 'POST') json_error('Ongeldige methode.', 405);
        $names = json_input()['names'] ?? [];
        json_out(['deleted' => backup_delete_many(is_array($names) ? $names : [])]);
    }

    case 'backup-purge': {
        require_admin(true);
        if ($method !== 'POST') json_error('Ongeldige methode.', 405);
        $in = json_input();
        $kind = in_array($in['kind'] ?? '', ['', 'auto', 'handmatig', 'herstel', 'upload', 'update'], true) ? (string) $in['kind'] : '';
        json_out(backup_purge($kind, (int) ($in['keep'] ?? 0), (int) ($in['days'] ?? 0), !empty($in['dry_run'])));
    }

    case 'backup-create': {
        require_admin(true);
        if ($method !== 'POST') json_error('Ongeldige methode.', 405);
        try {
            $name = backup_create('handmatig');
            backup_cleanup_retention();
        } catch (Throwable $e) {
            json_error($e->getMessage(), 500);
        }
        json_out(['ok' => true, 'name' => $name]);
    }

    case 'backup-download': {
        require_admin(true);
        $path = backup_path((string) ($_GET['name'] ?? ''));
        if ($path === null) json_error('Back-up niet gevonden.', 404);
        if (session_status() === PHP_SESSION_ACTIVE) session_write_close();
        header('Content-Type: application/zip');
        header('Content-Disposition: attachment; filename="' . basename($path) . '"');
        header('Content-Length: ' . filesize($path));
        header('X-Content-Type-Options: nosniff');
        readfile($path);
        exit;
    }

    case 'backup-delete': {
        require_admin(true);
        if ($method !== 'POST') json_error('Ongeldige methode.', 405);
        $bn = (string) (json_input()['name'] ?? '');
        $path = backup_path($bn);
        if ($path === null) json_error('Back-up niet gevonden.', 404);
        if ((backup_list()[0]['name'] ?? '') === $bn) json_error('De nieuwste back-up wordt altijd bewaard.');
        @unlink($path);
        json_out(['ok' => true]);
    }

    case 'backup-restore': {
        require_admin(true);
        if ($method !== 'POST') json_error('Ongeldige methode.', 405);
        $withFiles = false;
        if (isset($_FILES['backup'])) {
            $file = $_FILES['backup'];
            if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) json_error('Kies eerst een zip-bestand.');
            if (strtolower((string) pathinfo((string) $file['name'], PATHINFO_EXTENSION)) !== 'zip') json_error('Alleen een zip-bestand kan teruggezet worden.');
            $name = 'backup-upload-' . (new DateTimeImmutable('now', app_timezone()))->format('Ymd-His') . '.zip';
            $path = backups_dir() . '/' . $name;
            if (!move_uploaded_file((string) $file['tmp_name'], $path)) json_error('Het bestand kon niet bewaard worden.', 500);
            $withFiles = ($_POST['with_files'] ?? '') === '1';
        } else {
            $in = json_input();
            $path = backup_path((string) ($in['name'] ?? ''));
            if ($path === null) json_error('Back-up niet gevonden.', 404);
            $withFiles = !empty($in['with_files']);
        }
        if (session_status() === PHP_SESSION_ACTIVE) session_write_close();
        try {
            $res = backup_restore($path, $withFiles);
        } catch (Throwable $e) {
            json_error('Herstellen mislukt: ' . $e->getMessage(), 500);
        }
        json_out(['ok' => true] + $res);
    }

    /* ---------- Losse taken (to-do) ---------- */
    case 'todos': {
        require_login(true);
        ensure_report_tables();
        ensure_task_columns();
        todo_cleanup_expired();
        todo_merge_duplicates();
        $names = name_map();
        $params = [];
        $where = '';
        if (!is_planner()) {
            // Medewerkers zien de teamlijst, hun eigen taken en hun eigen meldingen.
            $where = ' WHERE (is_report = 0 AND (assigned_to IS NULL OR assigned_to = ? OR FIND_IN_SET(?, assignee_ids))) OR (is_report = 1 AND created_by = ?)';
            $params[] = user_id();
            $params[] = user_id();
            $params[] = user_id();
        }
        $rows = db_all('SELECT * FROM todo_items' . $where . ' ORDER BY is_done, position, created_at', $params);
        $photos = [];
        if ($rows) {
            $ids = array_column($rows, 'id');
            $marks = implode(',', array_fill(0, count($ids), '?'));
            foreach (db_all("SELECT id, todo_id FROM todo_photos WHERE todo_id IN ($marks) ORDER BY created_at", $ids) as $p) {
                $photos[$p['todo_id']][] = '/photo.php?todo=' . $p['id'];
            }
        }
        json_out(array_map(static function (array $r) use ($names, $photos): array {
            return [
                'id' => $r['id'],
                'title' => $r['title'],
                'description' => (string) ($r['description'] ?? ''),
                'is_report' => (bool) (int) ($r['is_report'] ?? 0),
                'scheduled_task_id' => $r['scheduled_task_id'] ?? null,
                'photos' => $photos[$r['id']] ?? [],
                'latitude' => isset($r['latitude']) && $r['latitude'] !== null ? (float) $r['latitude'] : null,
                'longitude' => isset($r['longitude']) && $r['longitude'] !== null ? (float) $r['longitude'] : null,
                'created_name' => $r['created_by'] ? ($names[$r['created_by']] ?? '') : '',
                'created_at' => utc_to_iso($r['created_at']),
                'is_done' => (bool) (int) $r['is_done'],
                'completed_at' => utc_to_iso($r['completed_at']),
                'completed_by' => $r['completed_by'],
                'completed_name' => $r['completed_by'] ? ($names[$r['completed_by']] ?? '') : '',
                'assigned_to' => $r['assigned_to'],
                'assigned_ids' => ($aids = array_values(array_filter(array_unique(array_merge($r['assigned_to'] ? [(string) $r['assigned_to']] : [], explode(',', (string) ($r['assignee_ids'] ?? ''))))))),
                'assigned_name' => implode(' & ', array_filter(array_map(static fn($u) => $names[$u] ?? '', $aids))),
                'is_priority' => (bool) (int) ($r['is_priority'] ?? 0),
            ];
        }, $rows));
    }

    case 'todo-report': {
        $user = require_login(true);
        ensure_report_tables();
        $title = trim((string) ($_POST['title'] ?? ''));
        $desc = trim((string) ($_POST['description'] ?? ''));
        if ($title === '') {
            json_error('Geef een korte titel op.');
        }
        $files = report_files('photos');
        if (count($files) > REPORT_MAX_PHOTOS) {
            json_error('Maximaal ' . REPORT_MAX_PHOTOS . ' foto\'s per melding.');
        }
        $rLat = isset($_POST['latitude']) && $_POST['latitude'] !== '' && is_numeric($_POST['latitude']) ? (float) $_POST['latitude'] : null;
        $rLng = isset($_POST['longitude']) && $_POST['longitude'] !== '' && is_numeric($_POST['longitude']) ? (float) $_POST['longitude'] : null;
        if ($rLat === null || $rLng === null || $rLat < -90 || $rLat > 90 || $rLng < -180 || $rLng > 180) {
            $rLat = null;
            $rLng = null;
        }
        $todoId = uuid();
        db_run(
            'INSERT INTO todo_items (id, title, description, is_report, created_by, position, latitude, longitude) VALUES (?, ?, ?, 1, ?, ?, ?, ?)',
            [$todoId, mb_substr($title, 0, 255), mb_substr($desc, 0, 5000), $user['id'], time(), $rLat, $rLng]
        );
        try {
            foreach ($files as $file) {
                $pid = uuid();
                $path = report_store_upload($file, 'todos/' . $todoId, $pid);
                db_run('INSERT INTO todo_photos (id, todo_id, storage_path, uploaded_by) VALUES (?,?,?,?)', [$pid, $todoId, $path, $user['id']]);
            }
        } catch (RuntimeException $e) {
            report_delete_photos($todoId);
            db_run('DELETE FROM todo_items WHERE id = ?', [$todoId]);
            json_error($e->getMessage());
        }
        $mailDesc = mb_substr($desc, 0, 1000);
        if ($rLat !== null) {
            $mailDesc = trim($mailDesc . "\n\nLocatie: https://www.google.com/maps?q=" . round($rLat, 7) . ',' . round($rLng, 7));
        }
        report_notify_planners($todoId, mb_substr($title, 0, 255), $user['id'], $mailDesc);
        json_out(['ok' => true, 'id' => $todoId]);
    }

    case 'todo-schedule': {
        $user = require_planner(true);
        ensure_report_tables();
        $in = json_input();
        $todo = db_one('SELECT * FROM todo_items WHERE id = ?', [(string) ($in['id'] ?? '')]);
        if (!$todo) {
            json_error('Melding niet gevonden.', 404);
        }
        if (!empty($todo['scheduled_task_id'])) {
            json_error('Deze melding is al ingepland.');
        }
        $date = (string) ($in['date'] ?? '');
        $startT = (string) ($in['start'] ?? '');
        $endT = (string) ($in['end'] ?? '');
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) || !preg_match('/^\d{2}:\d{2}$/', $startT) || !preg_match('/^\d{2}:\d{2}$/', $endT)) {
            json_error('Kies een dag, starttijd en eindtijd.');
        }
        $starts = local_to_utc($date . 'T' . $startT);
        $ends = local_to_utc($date . 'T' . $endT);
        if ($ends <= $starts) {
            json_error('Het einde moet na de start liggen.');
        }
        $assignee = ($in['assignee_id'] ?? '') !== '' ? (string) $in['assignee_id'] : null;
        if ($assignee) {
            assert_assignees_available([$assignee], $starts, $ends);
        }
        $desc = (string) ($todo['description'] ?? '');
        if ((int) ($todo['is_report'] ?? 0) === 1 && $todo['created_by']) {
            $desc = trim($desc . "\n\nGemeld door " . notif_person_name($todo['created_by']) . '.');
        }
        $taskId = uuid();
        db_run(
            'INSERT INTO tasks (id, title, description, starts_at, ends_at, status, assignee_id, created_by, latitude, longitude) VALUES (?,?,?,?,?,?,?,?,?,?)',
            [$taskId, $todo['title'], $desc, $starts, $ends, 'planned', $assignee, $user['id'], $todo['latitude'] ?? null, $todo['longitude'] ?? null]
        );
        // Foto's meenemen naar de taak (als kopie).
        $root = uploads_root();
        foreach (db_all('SELECT * FROM todo_photos WHERE todo_id = ? ORDER BY created_at', [$todo['id']]) as $p) {
            $src = $root . '/' . $p['storage_path'];
            if (!is_file($src)) {
                continue;
            }
            $dir = $root . '/' . $taskId;
            if (!is_dir($dir)) {
                @mkdir($dir, 0775, true);
            }
            $newId = uuid();
            $ext = pathinfo($src, PATHINFO_EXTENSION) ?: 'jpg';
            if (@copy($src, $dir . '/' . $newId . '.' . $ext)) {
                db_run('INSERT INTO task_photos (id, task_id, storage_path, uploaded_by) VALUES (?,?,?,?)', [$newId, $taskId, $taskId . '/' . $newId . '.' . $ext, $p['uploaded_by']]);
            }
        }
        db_run(
            'UPDATE todo_items SET scheduled_task_id = ?, is_done = 1, completed_at = UTC_TIMESTAMP(), completed_by = ? WHERE id = ?',
            [$taskId, $user['id'], $todo['id']]
        );
        $fresh = db_one('SELECT * FROM tasks WHERE id = ?', [$taskId]);
        if ($assignee && $fresh) {
            notify_assignment($fresh, db_one('SELECT id, email, full_name FROM users WHERE id = ?', [$assignee]));
        }
        if ($fresh) {
            notif_task_created($fresh, $user['id']);
        }
        if ((int) ($todo['is_report'] ?? 0) === 1 && $todo['created_by'] && $todo['created_by'] !== $user['id'] && $todo['created_by'] !== $assignee) {
            $when = (new DateTimeImmutable($date))->format('d-m-Y');
            notif_add((string) $todo['created_by'], 'task_assigned', 'Je melding is ingepland', $todo['title'] . ' staat gepland op ' . $when . '.', notif_person_name($user['id']), $taskId);
        }
        json_out(['ok' => true, 'task_id' => $taskId]);
    }

    case 'todo-add': {
        require_planner(true);
        $in = json_input();
        $titles = is_array($in['titles'] ?? null) ? $in['titles'] : [(string) ($in['title'] ?? '')];
        $assigned = ($in['assigned_to'] ?? '') !== '' ? (string) $in['assigned_to'] : null;
        if ($assigned !== null && db_one("SELECT 1 AS x FROM user_roles WHERE user_id = ? AND role = 'admin'", [$assigned])) $assigned = null;
        $added = 0;
        $tgTitles = [];
        $base = time();
        foreach ($titles as $raw) {
            $title = trim((string) $raw);
            if ($title === '') {
                continue;
            }
            // 1.8.109: bestaat deze losse taak al open, dan geen dubbel exemplaar.
            if ($existing = todo_find_open_duplicate($title)) {
                if ($existing['assigned_to'] === null && $assigned !== null) {
                    db_run('UPDATE todo_items SET assigned_to = ? WHERE id = ?', [$assigned, $existing['id']]);
                }
                continue;
            }
            $todoId = uuid();
            db_run(
                'INSERT INTO todo_items (id, title, assigned_to, created_by, position) VALUES (?, ?, ?, ?, ?)',
                [$todoId, mb_substr($title, 0, 255), $assigned, user_id(), $base + $added]
            );
            activity_write('todo-add', 'todo_items', $todoId, null, activity_snapshot('todo_items', $todoId));
            $added++;
            $tgTitles[] = $title;
        }
        if ($added === 0) {
            if (array_filter($titles, static fn($t) => trim((string) $t) !== '')) json_out(['ok' => true, 'added' => 0, 'merged' => true]);
            json_error('Geef minstens één taak op.');
        }
        foreach ($tgTitles as $tt) {
            telegram_group_event('todo', '• ' . tg_escape(mb_substr($tt, 0, 255)));
        }
        notif_todos_added($added, $assigned, user_id());
        json_out(['ok' => true, 'added' => $added]);
    }

    case 'task-priority':
    case 'todo-priority': {
        require_planner(true);
        if ($_SERVER['REQUEST_METHOD'] !== 'POST') json_error('Alleen POST.', 405);
        ensure_task_columns();
        $in = json_input();
        $table = $action === 'task-priority' ? 'tasks' : 'todo_items';
        $id = (string) ($in['id'] ?? '');
        if (!db_one("SELECT id FROM $table WHERE id = ?", [$id])) json_error('Taak niet gevonden.', 404);
        $wasPrio = (int) (db_one("SELECT is_priority FROM $table WHERE id = ?", [$id])['is_priority'] ?? 0);
        db_run("UPDATE $table SET is_priority = ? WHERE id = ?", [!empty($in['on']) ? 1 : 0, $id]);
        if (!empty($in['on']) && !$wasPrio) {
            $row = db_one("SELECT * FROM $table WHERE id = ?", [$id]);
            if ($table === 'tasks') {
                $tz = app_timezone();
                $day = (new DateTimeImmutable((string) $row['starts_at'], new DateTimeZone('UTC')))->setTimezone($tz)->format('Y-m-d');
                if ($day === (new DateTimeImmutable('today', $tz))->format('Y-m-d')) {
                    telegram_group_event('priority', telegram_task_line($row));
                }
            } elseif ($row) {
                telegram_group_event('priority', '• ' . tg_escape((string) $row['title']));
            }
        }
        json_out(['ok' => true]);
    }

    case 'todo-toggle': {
        require_login(true);
        $in = json_input();
        $todo = db_one('SELECT * FROM todo_items WHERE id = ?', [(string) ($in['id'] ?? '')]);
        if (!$todo) {
            json_error('Taak niet gevonden.', 404);
        }
        $todoIds = array_values(array_filter(array_merge($todo['assigned_to'] !== null ? [(string) $todo['assigned_to']] : [], explode(',', (string) ($todo['assignee_ids'] ?? '')))));
        if (!is_planner() && $todoIds && !in_array((string) user_id(), $todoIds, true)) {
            json_error('Geen toegang.', 403);
        }
        if (!is_planner() && (int) ($todo['is_report'] ?? 0) === 1) {
            json_error('Een melding wordt afgehandeld door de planner.', 403);
        }
        $done = !empty($in['is_done']);
        db_run(
            'UPDATE todo_items SET is_done = ?, completed_at = ?, completed_by = ? WHERE id = ?',
            [$done ? 1 : 0, $done ? gmdate('Y-m-d H:i:s') : null, $done ? user_id() : null, $todo['id']]
        );
        json_out(['ok' => true]);
    }

    case 'todo-reorder': {
        require_planner(true);
        $in = json_input();
        $ids = array_values(array_filter(array_map('strval', (array) ($in['ids'] ?? [])), static fn($v) => $v !== ''));
        foreach ($ids as $i => $id) {
            db_run('UPDATE todo_items SET position = ? WHERE id = ? AND is_report = 0', [$i + 1, $id]);
        }
        json_out(['ok' => true]);
    }

    case 'todo-delete': {
        require_planner(true);
        $in = json_input();
        ensure_report_tables();
        report_delete_photos((string) ($in['id'] ?? ''));
        db_run('DELETE FROM todo_items WHERE id = ?', [(string) ($in['id'] ?? '')]);
        json_out(['ok' => true]);
    }

    /* ---------- Notificaties ---------- */
    case 'notifications': {
        $user = require_login(true);
        $rows = db_all(
            'SELECT id, kind, title, body, actor_name, task_id, read_at, created_at FROM notifications WHERE recipient_id = ? ORDER BY created_at DESC LIMIT 50',
            [$user['id']]
        );
        $unread = db_one('SELECT COUNT(*) AS c FROM notifications WHERE recipient_id = ? AND read_at IS NULL', [$user['id']]);
        json_out([
            'unread' => (int) ($unread['c'] ?? 0),
            'items' => array_map(static fn(array $r): array => [
                'id' => $r['id'],
                'kind' => $r['kind'],
                'title' => $r['title'],
                'body' => $r['body'],
                'actor_name' => $r['actor_name'],
                'task_id' => $r['task_id'],
                'read' => $r['read_at'] !== null,
                'created_at' => utc_to_iso($r['created_at']),
            ], $rows),
        ]);
    }

    case 'notifications-read': {
        $user = require_login(true);
        $in = json_input();
        $id = (string) ($in['id'] ?? '');
        if ($id !== '') {
            db_run('UPDATE notifications SET read_at = UTC_TIMESTAMP() WHERE id = ? AND recipient_id = ? AND read_at IS NULL', [$id, $user['id']]);
        } else {
            db_run('UPDATE notifications SET read_at = UTC_TIMESTAMP() WHERE recipient_id = ? AND read_at IS NULL', [$user['id']]);
        }
        json_out(['ok' => true]);
    }

    case 'notifications-clear': {
        $user = require_login(true);
        db_run('DELETE FROM notifications WHERE recipient_id = ?', [$user['id']]);
        json_out(['ok' => true]);
    }

    /* ---------- Avant 530 ---------- */
    case 'avant-state': {
        require_permission('avant');
        json_out(avant_state());
    }
    case 'avant-log': {
        require_permission('avant');
        json_out(avant_log());
    }
    case 'avant-start': {
        $user = require_permission('avant');
        $in = json_input();
        $att = isset($in['attachment_id']) && $in['attachment_id'] !== '' ? (string) $in['attachment_id'] : null;
        try { avant_start($user, $att); } catch (RuntimeException $e) { json_error($e->getMessage(), 409); }
        json_out(['ok' => true]);
    }
    case 'avant-stop': {
        $user = require_permission('avant');
        $in = json_input();
        $end = isset($in['end_hours']) && is_numeric($in['end_hours']) ? (float) $in['end_hours'] : null;
        try { $r = avant_stop($user, $end, avant_clean_photo($in['photo'] ?? '')); } catch (RuntimeException $e) { json_error($e->getMessage(), 409); }
        json_out(['ok' => true] + $r);
    }
    case 'avant-service': {
        $user = require_permission('avant');
        $in = json_input();
        if (!isset($in['hours']) || !is_numeric($in['hours']) || (float) $in['hours'] < 0) json_error('Geef een geldige stand op.');
        avant_service($user, (float) $in['hours'], trim((string) ($in['note'] ?? '')), avant_clean_photo($in['photo'] ?? ''));
        json_out(['ok' => true]);
    }
    case 'avant-correct': {
        $user = require_permission('avant');
        $in = json_input();
        if (!isset($in['hours']) || !is_numeric($in['hours']) || (float) $in['hours'] < 0) json_error('Geef een geldige stand op.');
        if (is_admin() && isset($in['interval']) && is_numeric($in['interval']) && (float) $in['interval'] >= 0.5) {
            db_run('UPDATE machines SET service_interval = ? WHERE id = ?', [round((float) $in['interval'], 1), AVANT_ID]);
        }
        try { avant_correct($user, (float) $in['hours'], trim((string) ($in['note'] ?? '')), avant_clean_photo($in['photo'] ?? '')); } catch (RuntimeException $e) { json_error($e->getMessage(), 403); }
        json_out(['ok' => true]);
    }
    case 'avant-delete': {
        require_permission('avant');
        $in = json_input();
        try { avant_delete((string) ($in['kind'] ?? ''), (string) ($in['id'] ?? '')); } catch (RuntimeException $e) { json_error($e->getMessage(), 403); }
        json_out(['ok' => true]);
    }
    case 'avant-attachment-service': {
        $user = require_permission('avant');
        $in = json_input();
        $iv = isset($in['interval']) && is_numeric($in['interval']) ? (float) $in['interval'] : null;
        try { avant_attachment_service($user, (string) ($in['id'] ?? ''), trim((string) ($in['note'] ?? '')), $iv); } catch (RuntimeException $e) { json_error($e->getMessage(), 404); }
        json_out(['ok' => true]);
    }
    case 'avant-read-meter': {
        require_permission('avant');
        if (empty($_FILES['photo']['tmp_name'])) json_error('Geen foto ontvangen.');
        try {
            $rel = report_store_upload($_FILES['photo'], 'meter', uuid());
            $full = uploads_root() . '/' . $rel;
            $mime = (@getimagesize($full)['mime'] ?? 'image/jpeg');
            $hours = null; $err = null;
            try { $hours = avant_read_meter($full, $mime); } catch (RuntimeException $e) { $err = $e->getMessage(); }
            json_out(['photo' => $rel, 'hours' => $hours, 'error' => $err]);
        } catch (RuntimeException $e) {
            json_error($e->getMessage());
        }
    }
    case 'avant-ai-key': {
        require_admin(true);
        ensure_settings_columns();
        $in = json_input();
        $key = trim((string) ($in['key'] ?? ''));
        db_run('UPDATE app_settings SET gemini_api_key = ? WHERE id = 1', [$key !== '' ? mb_substr($key, 0, 255) : null]);
        json_out(['ok' => true]);
    }
    case 'tikklok-done': {
        $user = require_login(true);
        if ($method !== 'POST') json_error('Ongeldige methode.', 405);
        tikklok_confirm($user['id']);
        json_out(['ok' => true, 'state' => tikklok_state($user['id'])]);
    }
    case 'tikklok-out': {
        $user = require_login(true);
        if ($method !== 'POST') json_error('Ongeldige methode.', 405);
        tikklok_clock_out($user['id']);
        json_out(['ok' => true, 'state' => tikklok_state($user['id'])]);
    }
    case 'tikklok-undo': {
        $user = require_login(true);
        if ($method !== 'POST') json_error('Ongeldige methode.', 405);
        $body = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
        tikklok_undo($user['id'], ($body['action'] ?? '') === 'out' ? 'out' : 'in');
        json_out(['ok' => true, 'state' => tikklok_state($user['id'])]);
    }
    case 'permission-set': {
        $admin = require_admin(true);
        $in = json_input();
        $uid = (string) ($in['user_id'] ?? '');
        $perm = (string) ($in['permission'] ?? '');
        if (!in_array($perm, ['avant', 'tikklok'], true) || !db_one('SELECT id FROM users WHERE id = ?', [$uid])) json_error('Ongeldige gegevens.');
        set_permission($uid, $perm, !empty($in['on']), $admin['id']);
        json_out(['ok' => true]);
    }

    /* ---------- 1.8.60: Problemen en ideeën melden ---------- */
    case 'feedback-submit': {
        $user = require_login(true);
        if ($method !== 'POST') json_error('Ongeldige methode.', 405);
        ensure_feedback_tables();
        $kind = ($_POST['kind'] ?? '') === 'idea' ? 'idea' : 'problem';
        $message = trim((string) ($_POST['message'] ?? ''));
        if ($message === '') json_error('Beschrijf kort wat er mis ging of wat je voorstelt.');
        $context = json_decode((string) ($_POST['context'] ?? ''), true);
        $steps = json_decode((string) ($_POST['steps'] ?? ''), true);
        $id = uuid();
        try {
            $shot = feedback_store_file($_FILES['screenshot'] ?? null, $id, 'shot');
            $video = feedback_store_file($_FILES['video'] ?? null, $id, 'video');
        } catch (RuntimeException $e) {
            json_error($e->getMessage());
        }
        $row = [
            'id' => $id,
            'kind' => $kind,
            'message' => mb_substr($message, 0, 5000),
            'user_id' => $user['id'],
            'user_name' => (string) ($user['full_name'] ?: $user['email']),
            'user_role' => (string) user_role(),
            'page_url' => mb_substr((string) ($_POST['page'] ?? ''), 0, 1024),
            'app_version' => app_version(),
            'context_json' => is_array($context) ? json_encode($context, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) : null,
            'steps_json' => is_array($steps) ? json_encode(array_slice($steps, -50), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) : null,
            'screenshot_path' => $shot[0] ?? null,
            'video_path' => $video[0] ?? null,
            'video_mime' => $video[1] ?? null,
        ];
        db_run(
            'INSERT INTO feedback_reports (id, kind, message, user_id, user_name, user_role, page_url, app_version, context_json, steps_json, screenshot_path, video_path, video_mime) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
            array_values($row)
        );
        feedback_notify($row);
        json_out(['ok' => true, 'id' => $id]);
    }
    case 'feedback-list': {
        require_admin(true);
        ensure_feedback_tables();
        $rows = db_all('SELECT * FROM feedback_reports ORDER BY created_at DESC LIMIT 500');
        json_out(['items' => array_map(static fn(array $r): array => feedback_row_out($r), $rows), 'email' => feedback_email()]);
    }
    case 'feedback-get': {
        require_admin(true);
        ensure_feedback_tables();
        $r = db_one('SELECT * FROM feedback_reports WHERE id = ?', [(string) ($_GET['id'] ?? '')]);
        if (!$r) json_error('Melding niet gevonden.', 404);
        json_out(feedback_row_out($r, true));
    }
    case 'feedback-update': {
        require_admin(true);
        ensure_feedback_tables();
        $in = json_input();
        $id = (string) ($in['id'] ?? '');
        $status = (string) ($in['status'] ?? '');
        if (!isset(FEEDBACK_STATUS[$status]) || !db_one('SELECT id FROM feedback_reports WHERE id = ?', [$id])) json_error('Ongeldige gegevens.');
        db_run('UPDATE feedback_reports SET status = ?, admin_note = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?', [$status, mb_substr(trim((string) ($in['note'] ?? '')), 0, 5000) ?: null, $id]);
        json_out(['ok' => true]);
    }
    case 'feedback-delete': {
        require_admin(true);
        ensure_feedback_tables();
        $id = (string) (json_input()['id'] ?? '');
        $r = db_one('SELECT screenshot_path, video_path FROM feedback_reports WHERE id = ?', [$id]);
        if (!$r) json_error('Melding niet gevonden.', 404);
        foreach ([$r['screenshot_path'], $r['video_path']] as $p) { if ($p) @unlink(uploads_root() . '/' . $p); }
        db_run('DELETE FROM feedback_reports WHERE id = ?', [$id]);
        json_out(['ok' => true]);
    }
    case 'feedback-email': {
        require_admin(true);
        ensure_feedback_tables();
        $email = trim((string) (json_input()['email'] ?? ''));
        if ($email !== '' && !filter_var($email, FILTER_VALIDATE_EMAIL)) json_error('Dit is geen geldig e-mailadres.');
        db_run('UPDATE app_settings SET feedback_email = ? WHERE id = 1', [$email !== '' ? $email : null]);
        json_out(['ok' => true]);
    }

    case 'task-messages': {
        $me = require_login(true);
        $taskId = (string) ($_GET['task_id'] ?? '');
        $task = db_one('SELECT * FROM tasks WHERE id = ?', [$taskId]);
        if (!$task || !can_access_task($task)) json_error('Taak niet gevonden.', 404);
        ensure_task_message_tables();
        $rows = db_all(
            'SELECT m.id, m.user_id, m.body, m.created_at, m.deleted_at, u.full_name, u.email
             FROM task_messages m
             LEFT JOIN users u ON u.id = m.user_id
             WHERE m.task_id = ? AND m.deleted_at IS NULL
             ORDER BY m.created_at ASC',
            [$taskId]
        );
        task_messages_mark_read($taskId, (string) $me['id']);
        $now = time();
        $out = [];
        foreach ($rows as $r) {
            $name = trim((string) ($r['full_name'] ?? ''));
            if ($name === '') $name = (string) ($r['email'] ?? 'Iemand');
            $out[] = [
                'id' => (string) $r['id'],
                'user_id' => (string) $r['user_id'],
                'author' => $name,
                'body' => (string) $r['body'],
                'created_at' => utc_to_iso((string) $r['created_at']),
                'mine' => (string) $r['user_id'] === (string) $me['id'],
                'can_delete' => task_message_can_delete($r, (string) $me['id'], $now),
            ];
        }
        json_out(['messages' => $out, 'my_id' => (string) $me['id']]);
    }

    case 'task-message-send': {
        $me = require_login(true);
        require_csrf();
        $in = json_input();
        $taskId = (string) ($in['task_id'] ?? '');
        $body = trim((string) ($in['body'] ?? ''));
        if ($body === '') json_error('Typ eerst een bericht.');
        if (mb_strlen($body) > TASK_MSG_MAX_LEN) json_error('Bericht is te lang (max. ' . TASK_MSG_MAX_LEN . ' tekens).');
        $task = db_one('SELECT * FROM tasks WHERE id = ?', [$taskId]);
        if (!$task || !can_access_task($task)) json_error('Taak niet gevonden.', 404);
        ensure_task_message_tables();
        $id = uuid();
        db_run(
            'INSERT INTO task_messages (id, task_id, user_id, body) VALUES (?, ?, ?, ?)',
            [$id, $taskId, (string) $me['id'], $body]
        );
        task_messages_mark_read($taskId, (string) $me['id']);
        $actor = notif_person_name((string) $me['id']);
        $preview = mb_strlen($body) > 120 ? mb_substr($body, 0, 119) . '…' : $body;
        $recipients = task_message_recipients($task, task_assignee_ids($task), (string) $me['id'], task_thread_participant_ids($taskId));
        foreach ($recipients as $rid) {
            notif_add($rid, 'task_message', 'Nieuw bericht: ' . (string) $task['title'], $actor . ': ' . $preview, $actor, $taskId);
            if (user_wants_channel($rid, 'task_message', 'push')) {
                send_push($rid, 'Bericht: ' . (string) $task['title'], $actor . ': ' . $preview, ['url' => '/?page=taak&id=' . $taskId]);
            }
        }
        $hasPushSub = (bool) db_one('SELECT id FROM push_subscriptions WHERE user_id = ? LIMIT 1', [(string) $me['id']]);
        $pushActive = $hasPushSub && user_wants_channel((string) $me['id'], 'task_message', 'push');
        json_out(['ok' => true, 'id' => $id, 'push_active' => $pushActive]);
    }

    case 'task-message-delete': {
        $me = require_login(true);
        require_csrf();
        $id = (string) (json_input()['id'] ?? '');
        ensure_task_message_tables();
        $msg = db_one('SELECT * FROM task_messages WHERE id = ?', [$id]);
        if (!$msg) json_error('Bericht niet gevonden.', 404);
        if (!task_message_can_delete($msg, (string) $me['id'], time())) {
            json_error('Je kunt alleen je eigen bericht binnen 5 minuten verwijderen.', 403);
        }
        db_run('UPDATE task_messages SET deleted_at = UTC_TIMESTAMP() WHERE id = ?', [$id]);
        json_out(['ok' => true]);
    }

    default:
        json_error('Onbekende actie.', 404);
}
