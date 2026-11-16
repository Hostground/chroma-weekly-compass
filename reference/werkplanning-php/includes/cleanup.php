<?php
declare(strict_types=1);

/*
 * 1.8.31 — Beheer en opschonen van verzonden berichten en back-ups.
 * Instellingen staan in storage/cleanup.json (geen databasewijziging nodig).
 */

function cleanup_settings(): array
{
    $def = ['delivery_days' => 180, 'backup_days' => BACKUP_RETENTION_DAYS, 'backup_max' => 0, 'activity_days' => 365, 'trash_days' => 30];
    $file = storage_root() . '/cleanup.json';
    $data = is_file($file) ? json_decode((string) file_get_contents($file), true) : null;
    if (!is_array($data)) return $def;
    foreach ($def as $k => $v) {
        $def[$k] = max(0, (int) ($data[$k] ?? $v));
    }
    return $def;
}

function cleanup_settings_save(array $in): array
{
    $s = cleanup_settings();
    foreach (array_keys($s) as $k) {
        if (array_key_exists($k, $in)) $s[$k] = max(0, min(3650, (int) $in[$k]));
    }
    @file_put_contents(storage_root() . '/cleanup.json', json_encode($s));
    return $s;
}

/* ---------- Verzonden berichten ---------- */

function delivery_where(string $filter, string $q, array &$args): string
{
    $map = [
        'failed' => "status = 'failed'",
        'opened' => "channel = 'email' AND opened_at IS NOT NULL",
        'unopened' => "channel = 'email' AND status = 'sent' AND opened_at IS NULL",
        'push' => "channel = 'push'",
        'email' => "channel = 'email'",
        'telegram' => "channel = 'telegram'",
    ];
    $where = $map[$filter] ?? '1=1';
    if ($q !== '') {
        $like = '%' . str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $q) . '%';
        $where .= ' AND (recipient_name LIKE ? OR recipient_email LIKE ? OR subject LIKE ?)';
        array_push($args, $like, $like, $like);
    }
    return $where;
}

function delivery_page(string $filter, string $q, int $page, int $per): array
{
    ensure_delivery_tables();
    $per = max(5, min(100, $per));
    $page = max(1, $page);
    $args = [];
    $where = delivery_where($filter, $q, $args);
    $total = (int) (db_one("SELECT COUNT(*) AS n FROM delivery_log WHERE $where", $args)['n'] ?? 0);
    $offset = ($page - 1) * $per;
    $rows = db_all("SELECT * FROM delivery_log WHERE $where ORDER BY created_at DESC LIMIT $per OFFSET $offset", $args);
    return ['items' => array_map('delivery_row_out', $rows), 'total' => $total, 'page' => $page, 'per' => $per];
}

function delivery_delete(array $ids): int
{
    ensure_delivery_tables();
    $ids = array_values(array_filter(array_map('strval', $ids), static fn($v) => preg_match('/^[a-f0-9\-]{36}$/i', $v)));
    if (!$ids) return 0;
    $n = 0;
    foreach (array_chunk($ids, 200) as $chunk) {
        $ph = implode(',', array_fill(0, count($chunk), '?'));
        $n += (int) (db_one("SELECT COUNT(*) AS n FROM delivery_log WHERE id IN ($ph)", $chunk)['n'] ?? 0);
        db_run("DELETE FROM delivery_log WHERE id IN ($ph)", $chunk);
    }
    return $n;
}

/** $status: all | sent | failed. Mislukte berichten die nog opnieuw kunnen, blijven altijd staan. */
function delivery_purge(int $days, string $status, bool $dryRun): int
{
    ensure_delivery_tables();
    $days = max(1, $days);
    $cut = (new DateTimeImmutable('now', new DateTimeZone('UTC')))->modify("-{$days} days")->format('Y-m-d H:i:s');
    $where = 'created_at < ? AND status <> \'retrying\' AND NOT (status = \'failed\' AND attempts < ?)';
    $args = [$cut, DELIVERY_MAX_ATTEMPTS];
    if ($status === 'sent') $where .= " AND status IN ('sent','skipped')";
    elseif ($status === 'failed') $where .= " AND status = 'failed'";
    $n = (int) (db_one("SELECT COUNT(*) AS n FROM delivery_log WHERE $where", $args)['n'] ?? 0);
    if (!$dryRun && $n > 0) db_run("DELETE FROM delivery_log WHERE $where", $args);
    return $n;
}

function delivery_auto_purge(): int
{
    $d = cleanup_settings()['delivery_days'];
    return $d > 0 ? delivery_purge($d, 'all', false) : 0;
}

/* ---------- Back-ups ---------- */

function backup_type_key(string $type): string
{
    return ['Automatisch' => 'auto', 'Handmatig' => 'handmatig', 'Voor herstel' => 'herstel', 'Geüpload' => 'upload', 'Voor update' => 'update'][$type] ?? 'update';
}

function backup_list_full(): array
{
    $list = backup_list();
    foreach ($list as $i => $b) {
        $list[$i]['kind'] = backup_type_key($b['type']);
        $list[$i]['bytes'] = (int) @filesize(backups_dir() . '/' . $b['name']);
        $list[$i]['newest'] = $i === 0;
    }
    return $list;
}

function backup_delete_many(array $names): int
{
    $list = backup_list();
    $newest = $list[0]['name'] ?? '';
    $n = 0;
    foreach ($names as $name) {
        $name = (string) $name;
        if ($name === $newest) continue;
        $p = backup_path($name);
        if ($p !== null && @unlink($p)) $n++;
    }
    return $n;
}

/** Bepaalt welke back-ups weg mogen. $kind '' = alle soorten; $keep = nieuwste N per selectie bewaren. */
function backup_purge(string $kind, int $keep, int $days, bool $dryRun): array
{
    $list = backup_list_full();
    $cands = array_values(array_filter($list, static fn($b) => !$b['newest'] && ($kind === '' || $b['kind'] === $kind)));
    $limit = $days > 0 ? time() - $days * 86400 : null;
    $del = [];
    foreach ($cands as $i => $b) {
        if (($keep > 0 && $i >= $keep) || ($limit !== null && $b['ts'] < $limit)) $del[] = $b;
    }
    $bytes = array_sum(array_column($del, 'bytes'));
    if (!$dryRun) {
        foreach ($del as $b) { $p = backup_path($b['name']); if ($p) @unlink($p); }
    }
    return ['count' => count($del), 'bytes' => $bytes, 'size' => human_size($bytes)];
}
