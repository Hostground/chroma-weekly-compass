<?php
declare(strict_types=1);

/*
 * 1.8.86 — Mediabibliotheek: alle uploads op één plek, met prullenbak.
 * Verwijderde bestanden gaan naar uploads/.trash/ en blijven 30 dagen (instelbaar) terug te zetten.
 */

function ensure_media_trash(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    db_run("CREATE TABLE IF NOT EXISTS media_trash (
        id CHAR(36) NOT NULL PRIMARY KEY,
        source VARCHAR(32) NOT NULL,
        item_id VARCHAR(64) NULL,
        path VARCHAR(512) NOT NULL,
        row_json MEDIUMTEXT NULL,
        size BIGINT NOT NULL DEFAULT 0,
        deleted_by CHAR(36) NULL,
        deleted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY media_trash_path_idx (path(191)),
        KEY media_trash_deleted_idx (deleted_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
}

function media_safe_rel(string $rel): ?string
{
    $rel = ltrim(str_replace('\\', '/', $rel), '/');
    if ($rel === '' || preg_match('/[\x00-\x1f]/', $rel) || str_contains($rel, '..') || preg_match('~(^|/)\.~', $rel)) return null;
    return $rel;
}

function media_checked_path(string $rel, bool $trash = false): ?string
{
    $rel = media_safe_rel($rel);
    if ($rel === null) return null;
    $root = realpath(uploads_root());
    if ($root === false) return null;
    $path = $root . ($trash ? '/.trash/' : '/') . $rel;
    $probe = $path;
    while (!file_exists($probe) && !is_link($probe) && dirname($probe) !== $probe) $probe = dirname($probe);
    $actual = realpath($probe);
    if ($actual === false || ($actual !== $root && !str_starts_with($actual, $root . '/'))) return null;
    return $path;
}

/** Verplaatst een bestand naar de prullenbak en bewaart de databaseregel om terug te kunnen zetten. */
function media_trash_file(string $rel, string $source = 'file', array $row = []): ?string
{
    $rel = media_safe_rel($rel);
    if ($rel === null) throw new RuntimeException('Ongeldig bestandspad.');
    ensure_media_trash();
    $root = uploads_root();
    $src = media_checked_path($rel);
    $dst = media_checked_path($rel, true);
    if ($src === null || $dst === null) throw new RuntimeException('Ongeldig bestandspad.');
    $size = is_file($src) ? (int) filesize($src) : 0;
    if (is_file($src)) {
        if (!is_dir(dirname($dst))) @mkdir(dirname($dst), 0775, true);
        if (file_exists($dst) || !@rename($src, $dst)) throw new RuntimeException('Bestand kon niet naar de prullenbak; het origineel blijft behouden.');
    }
    $id = uuid();
    db_run('INSERT INTO media_trash (id, source, item_id, path, row_json, size, deleted_by, deleted_at) VALUES (?,?,?,?,?,?,?,UTC_TIMESTAMP())', [
        $id, $source, (string) ($row['id'] ?? ''), $rel, $row ? json_encode($row, JSON_UNESCAPED_UNICODE) : null, $size, user_id(),
    ]);
    return $id;
}

/** Zet een bestand terug uit de prullenbak (alleen het bestand). */
function media_untrash(string $rel): bool
{
    $rel = media_safe_rel($rel);
    if ($rel === null) throw new RuntimeException('Ongeldig bestandspad.');
    ensure_media_trash();
    $root = uploads_root();
    $from = media_checked_path($rel, true);
    $to = media_checked_path($rel);
    if ($from === null || $to === null) throw new RuntimeException('Ongeldig bestandspad.');
    if (is_file($from)) {
        if (!is_dir(dirname($to))) @mkdir(dirname($to), 0775, true);
        if (file_exists($to) || !@rename($from, $to)) throw new RuntimeException('Terugzetten mislukt; het bestand blijft in de prullenbak.');
    } elseif (!is_file($to)) {
        throw new RuntimeException('Bestand ontbreekt; de prullenbakregistratie blijft behouden.');
    }
    db_run('DELETE FROM media_trash WHERE path = ?', [$rel]);
    return true;
}

function media_mime(string $path): string
{
    return match (strtolower(pathinfo($path, PATHINFO_EXTENSION))) {
        'png' => 'image/png', 'webp' => 'image/webp', 'gif' => 'image/gif', 'jpg', 'jpeg' => 'image/jpeg',
        'webm' => 'video/webm', 'mp4' => 'video/mp4', 'mov' => 'video/quicktime', 'pdf' => 'application/pdf',
        default => 'application/octet-stream',
    };
}

function media_source_labels(): array
{
    return ['task' => 'Taakfoto', 'todo' => 'Meldingsfoto', 'feedback' => 'Feedback', 'machine' => 'Machinefoto', 'file' => 'Los bestand', 'trash' => 'Prullenbak'];
}

/** Alle bestanden. Elk item heeft een sleutel "bron:id[:veld]". */
function media_all(): array
{
    ensure_report_tables();
    ensure_media_trash();
    $root = uploads_root();
    $names = [];
    foreach (db_all('SELECT id, full_name, email FROM users') as $u) $names[$u['id']] = $u['full_name'] ?: $u['email'];
    $items = [];
    $known = [];
    $add = static function (array $it) use (&$items, &$known, $root, $names): void {
        $full = media_checked_path((string) $it['path']);
        if ($full === null) return;
        $it['exists'] = is_file($full);
        $it['size'] = $it['exists'] ? (int) filesize($full) : 0;
        $it['mime'] = media_mime($it['path']);
        $it['name'] = basename($it['path']);
        $it['uploader'] = $it['uploaded_by'] ? ($names[$it['uploaded_by']] ?? 'Onbekend') : '';
        $it['created_at'] = utc_to_iso($it['created_at']);
        $known[$it['path']] = true;
        $items[] = $it;
    };
    foreach (db_all('SELECT p.id, p.storage_path, p.uploaded_by, p.created_at, p.task_id, t.title FROM task_photos p LEFT JOIN tasks t ON t.id = p.task_id') as $p) {
        $add(['key' => 'task:' . $p['id'], 'source' => 'task', 'path' => $p['storage_path'], 'uploaded_by' => $p['uploaded_by'], 'created_at' => $p['created_at'], 'linked' => $p['title'] !== null, 'link_label' => $p['title'] ?? '', 'link' => $p['title'] !== null ? '/?page=taak&id=' . $p['task_id'] : null]);
    }
    foreach (db_all('SELECT p.id, p.storage_path, p.uploaded_by, p.created_at, p.todo_id, t.title FROM todo_photos p LEFT JOIN todo_items t ON t.id = p.todo_id') as $p) {
        $add(['key' => 'todo:' . $p['id'], 'source' => 'todo', 'path' => $p['storage_path'], 'uploaded_by' => $p['uploaded_by'], 'created_at' => $p['created_at'], 'linked' => $p['title'] !== null, 'link_label' => $p['title'] ?? '', 'link' => null]);
    }
    try {
        ensure_feedback_tables();
        foreach (db_all('SELECT id, user_id, message, screenshot_path, video_path, created_at FROM feedback_reports WHERE screenshot_path IS NOT NULL OR video_path IS NOT NULL') as $f) {
            foreach (['screenshot_path' => 'shot', 'video_path' => 'video'] as $col => $suffix) {
                if (!$f[$col]) continue;
                $add(['key' => 'feedback:' . $f['id'] . ':' . $suffix, 'source' => 'feedback', 'path' => $f[$col], 'uploaded_by' => $f['user_id'], 'created_at' => $f['created_at'], 'linked' => true, 'link_label' => mb_substr((string) $f['message'], 0, 60), 'link' => '/?page=meldingen']);
            }
        }
    } catch (Throwable) {
    }
    try {
        ensure_machine_tables();
        foreach (['machine_sessions' => 's', 'machine_logs' => 'l'] as $tbl => $p) {
            $dateCol = $tbl === 'machine_sessions' ? 'started_at' : 'created_at';
            foreach (db_all("SELECT id, user_id, photo_path, {$dateCol} AS created_at FROM {$tbl} WHERE photo_path IS NOT NULL") as $m) {
                $add(['key' => 'machine:' . $p . '-' . $m['id'], 'source' => 'machine', 'path' => $m['photo_path'], 'uploaded_by' => $m['user_id'], 'created_at' => $m['created_at'], 'linked' => true, 'link_label' => 'Avant', 'link' => '/?page=avant']);
            }
        }
    } catch (Throwable) {
    }
    // Losse bestanden op schijf zonder koppeling
    if (is_dir($root)) {
        $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS));
        foreach ($it as $file) {
            if (!$file->isFile() || $file->isLink()) continue;
            $rel = ltrim(substr($file->getPathname(), strlen($root)), '/');
            if (str_starts_with($rel, '.') || isset($known[$rel])) continue;
            $add(['key' => 'file:' . base64_encode($rel), 'source' => 'file', 'path' => $rel, 'uploaded_by' => null, 'created_at' => gmdate('Y-m-d H:i:s', (int) $file->getMTime()), 'linked' => false, 'link_label' => '', 'link' => null]);
        }
    }
    return $items;
}

function media_trash_items(): array
{
    ensure_media_trash();
    $names = [];
    foreach (db_all('SELECT id, full_name, email FROM users') as $u) $names[$u['id']] = $u['full_name'] ?: $u['email'];
    return array_map(static fn($t) => [
        'key' => 'trash:' . $t['id'], 'source' => 'trash', 'orig_source' => $t['source'], 'path' => $t['path'], 'name' => basename($t['path']),
        'size' => (int) $t['size'], 'mime' => media_mime($t['path']), 'exists' => is_file(uploads_root() . '/.trash/' . $t['path']),
        'uploader' => $t['deleted_by'] ? ('verwijderd door ' . ($names[$t['deleted_by']] ?? 'onbekend')) : '', 'created_at' => utc_to_iso($t['deleted_at']),
        'linked' => false, 'link_label' => '', 'link' => null,
    ], db_all('SELECT * FROM media_trash ORDER BY deleted_at DESC'));
}

function media_list(array $f, int $page, int $per = 60): array
{
    $src = (string) ($f['source'] ?? '');
    $items = $src === 'trash' ? media_trash_items() : media_all();
    $allSize = 0;
    foreach ($items as $i) $allSize += $i['size'];
    $totalAll = count($items);
    $items = array_values(array_filter($items, static function ($i) use ($f, $src) {
        if ($src !== '' && $src !== 'trash' && $i['source'] !== $src) return false;
        if (!empty($f['orphan']) && $i['linked']) return false;
        if (!empty($f['user']) && ($i['uploaded_by'] ?? null) !== $f['user']) return false;
        if (!empty($f['from']) && substr((string) $i['created_at'], 0, 10) < $f['from']) return false;
        if (!empty($f['to']) && substr((string) $i['created_at'], 0, 10) > $f['to']) return false;
        if (!empty($f['q']) && stripos($i['name'] . ' ' . $i['link_label'] . ' ' . $i['uploader'], (string) $f['q']) === false) return false;
        return true;
    }));
    usort($items, static fn($a, $b) => strcmp((string) $b['created_at'], (string) $a['created_at']));
    $total = count($items);
    $size = 0;
    foreach ($items as $i) $size += $i['size'];
    $page = max(1, $page);
    $slice = array_slice($items, ($page - 1) * $per, $per);
    foreach ($slice as &$s) $s['url'] = '/?api=admin-media-file&key=' . rawurlencode($s['key']);
    unset($s);
    return ['items' => $slice, 'total' => $total, 'size' => $size, 'all_total' => $totalAll, 'all_size' => $allSize, 'page' => $page, 'per' => $per, 'sources' => media_source_labels()];
}

/** Zoekt een item op sleutel: [pad op schijf, item]. */
function media_resolve(string $key): ?array
{
    if (str_starts_with($key, 'trash:')) {
        ensure_media_trash();
        $t = db_one('SELECT * FROM media_trash WHERE id = ?', [substr($key, 6)]);
        $path = $t ? media_checked_path((string) $t['path'], true) : null;
        return $t && $path !== null ? [$path, ['source' => 'trash', 'path' => $t['path'], 'row' => $t]] : null;
    }
    foreach (media_all() as $i) {
        if ($i['key'] === $key) return [uploads_root() . '/' . $i['path'], $i];
    }
    return null;
}

function media_delete(string $key): int
{
    if (str_starts_with($key, 'trash:')) {
        // Definitief verwijderen
        $r = media_resolve($key);
        if (!$r) return 0;
        if (is_file($r[0]) && !@unlink($r[0])) throw new RuntimeException('Bestand kon niet definitief verwijderd worden.');
        db_run('DELETE FROM media_trash WHERE id = ?', [$r[1]['row']['id']]);
        activity_write('media-purge', null, null, null, null, 'Bestand definitief verwijderd: ' . $r[1]['path']);
        return 1;
    }
    $r = media_resolve($key);
    if (!$r) return 0;
    [, $i] = $r;
    [$src, $rest] = explode(':', $key, 2) + [1 => ''];
    $trashId = null;
    if ($src === 'task') {
        $row = db_one('SELECT * FROM task_photos WHERE id = ?', [$rest]) ?? [];
        $trashId = media_trash_file($i['path'], 'task_photos', $row);
        db_run('DELETE FROM task_photos WHERE id = ?', [$rest]);
    } elseif ($src === 'todo') {
        $row = db_one('SELECT * FROM todo_photos WHERE id = ?', [$rest]) ?? [];
        $trashId = media_trash_file($i['path'], 'todo_photos', $row);
        db_run('DELETE FROM todo_photos WHERE id = ?', [$rest]);
    } elseif ($src === 'feedback') {
        [$fid, $which] = explode(':', $rest, 2) + [1 => 'shot'];
        $col = $which === 'video' ? 'video_path' : 'screenshot_path';
        $trashId = media_trash_file($i['path'], 'feedback', ['id' => $fid, 'col' => $col]);
        db_run("UPDATE feedback_reports SET {$col} = NULL WHERE id = ?", [$fid]);
    } elseif ($src === 'machine') {
        $tbl = str_starts_with($rest, 's-') ? 'machine_sessions' : 'machine_logs';
        $mid = substr($rest, 2);
        $trashId = media_trash_file($i['path'], 'machine', ['id' => $mid, 'table' => $tbl]);
        db_run("UPDATE {$tbl} SET photo_path = NULL WHERE id = ?", [$mid]);
    } else {
        $trashId = media_trash_file($i['path'], 'file', []);
    }
    activity_write('media-delete', 'media_trash', $trashId, null, null, 'Bestand verwijderd: ' . $i['path']);
    return 1;
}

function media_restore(string $trashId): void
{
    ensure_media_trash();
    $t = db_one('SELECT * FROM media_trash WHERE id = ?', [$trashId]);
    if (!$t) throw new RuntimeException('Niet meer in de prullenbak.');
    $row = $t['row_json'] ? (json_decode((string) $t['row_json'], true) ?: []) : [];
    media_untrash((string) $t['path']);
    if ($t['source'] === 'task_photos' && $row) {
        if (!db_one('SELECT id FROM tasks WHERE id = ?', [$row['task_id'] ?? ''])) throw new RuntimeException('De taak van deze foto bestaat niet meer; het bestand staat nu bij de losse bestanden.');
        activity_insert_row('task_photos', $row);
    } elseif ($t['source'] === 'todo_photos' && $row) {
        if (!db_one('SELECT id FROM todo_items WHERE id = ?', [$row['todo_id'] ?? ''])) throw new RuntimeException('De melding bestaat niet meer; het bestand staat nu bij de losse bestanden.');
        activity_insert_row('todo_photos', $row);
    } elseif ($t['source'] === 'feedback' && $row && in_array($row['col'] ?? '', ['screenshot_path', 'video_path'], true)) {
        db_run("UPDATE feedback_reports SET {$row['col']} = ? WHERE id = ?", [$t['path'], $row['id']]);
    } elseif ($t['source'] === 'machine' && $row && in_array($row['table'] ?? '', ['machine_sessions', 'machine_logs'], true)) {
        db_run("UPDATE {$row['table']} SET photo_path = ? WHERE id = ?", [$t['path'], $row['id']]);
    }
    activity_write('media-restore', 'media_trash', $trashId, null, null, 'Bestand teruggezet: ' . $t['path']);
}

/** Opruimen: niet-gekoppelde en/of oude bestanden. Met dryRun alleen tellen. */
function media_purge(bool $orphan, int $olderDays, string $source, bool $dryRun): array
{
    $items = media_all();
    $limit = $olderDays > 0 ? gmdate('Y-m-d', time() - $olderDays * 86400) : null;
    $hit = array_filter($items, static function ($i) use ($orphan, $limit, $source) {
        if ($source !== '' && $i['source'] !== $source) return false;
        if ($orphan && $i['linked']) return false;
        if ($limit !== null && substr((string) $i['created_at'], 0, 10) >= $limit) return false;
        return $orphan || $limit !== null;
    });
    $bytes = array_sum(array_column($hit, 'size'));
    if (!$dryRun) foreach ($hit as $i) media_delete($i['key']);
    return ['count' => count($hit), 'bytes' => $bytes];
}

function media_trash_auto_purge(): int
{
    ensure_media_trash();
    $d = (int) (cleanup_settings()['trash_days'] ?? 30);
    if ($d <= 0) return 0;
    $n = 0;
    foreach (db_all('SELECT id, path FROM media_trash WHERE deleted_at < (UTC_TIMESTAMP() - INTERVAL ? DAY)', [$d]) as $t) {
        $path = media_checked_path((string) $t['path'], true);
        if ($path === null || is_file($path) && !@unlink($path)) continue;
        db_run('DELETE FROM media_trash WHERE id = ?', [$t['id']]);
        $n++;
    }
    return $n;
}
