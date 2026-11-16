<?php
declare(strict_types=1);

/**
 * Back-up en herstel voor de beheerder.
 * Back-ups staan in storage/backups als zip met database.sql + app-bestanden.
 * Automatische back-up: één per dag via cron.php. Retentie: 30 dagen.
 */

const BACKUP_RETENTION_DAYS = 30;

function backup_valid_name(string $name): bool
{
    return (bool) preg_match('/^backup-[a-z0-9\-]+\.zip$/', $name);
}

function backup_path(string $name): ?string
{
    if (!backup_valid_name($name)) {
        return null;
    }
    $path = backups_dir() . '/' . $name;
    return is_file($path) ? $path : null;
}

function backup_type(string $name): string
{
    if (str_starts_with($name, 'backup-auto-')) return 'Automatisch';
    if (str_starts_with($name, 'backup-handmatig-')) return 'Handmatig';
    if (str_starts_with($name, 'backup-voor-herstel-')) return 'Voor herstel';
    if (str_starts_with($name, 'backup-upload-')) return 'Geüpload';
    return 'Voor update';
}

/** Maakt een back-up. $kind: auto | handmatig | voor-herstel */
function backup_create(string $kind = 'handmatig'): string
{
    if (!class_exists('ZipArchive')) {
        throw new RuntimeException('De PHP-uitbreiding zip ontbreekt op deze server.');
    }
    @set_time_limit(600);
    $tmp = storage_root() . '/tmp-backup-' . bin2hex(random_bytes(6));
    @mkdir($tmp, 0775, true);
    try {
        $dump = dump_database($tmp);
        if ($dump === null) {
            throw new RuntimeException('De databasedump is mislukt.');
        }
        $name = 'backup-' . $kind . '-' . (new DateTimeImmutable('now', app_timezone()))->format('Ymd-His') . '.zip';
        $path = backups_dir() . '/' . $name;
        $zip = new ZipArchive();
        if ($zip->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
            throw new RuntimeException('De back-up kon niet aangemaakt worden. Controleer de schrijfrechten van de map storage.');
        }
        $skip = update_skip_names();
        $items = new RecursiveIteratorIterator(
            new RecursiveDirectoryIterator(APP_ROOT, FilesystemIterator::SKIP_DOTS),
            RecursiveIteratorIterator::SELF_FIRST
        );
        foreach ($items as $item) {
            $relative = ltrim(str_replace('\\', '/', substr($item->getPathname(), strlen(APP_ROOT))), '/');
            if (in_array(explode('/', $relative)[0], $skip, true)) continue;
            $item->isDir() ? $zip->addEmptyDir('files/' . $relative) : $zip->addFile($item->getPathname(), 'files/' . $relative);
        }
        $zip->addFile($dump, 'database.sql');
        $zip->close();
        return $name;
    } finally {
        rrmdir($tmp);
    }
}

/** Verwijdert back-ups ouder dan 30 dagen; de nieuwste blijft altijd bewaard. */
function backup_cleanup_retention(): int
{
    $files = glob(backups_dir() . '/backup-*.zip') ?: [];
    usort($files, static fn($a, $b) => filemtime($b) <=> filemtime($a));
    $cfg = function_exists('cleanup_settings') ? cleanup_settings() : ['backup_days' => BACKUP_RETENTION_DAYS, 'backup_max' => 0];
    $limit = $cfg['backup_days'] > 0 ? time() - $cfg['backup_days'] * 86400 : 0;
    $max = (int) $cfg['backup_max'];
    $removed = 0;
    foreach (array_slice($files, 1) as $i => $file) {
        $over = $max > 0 && ($i + 1) >= $max;
        if (((($limit > 0 && filemtime($file) < $limit)) || $over) && @unlink($file)) {
            $removed++;
        }
    }
    return $removed;
}

/** Maakt maximaal één automatische back-up per dag. Geeft de naam terug of null. */
function backup_auto_daily(): ?string
{
    $today = (new DateTimeImmutable('now', app_timezone()))->format('Ymd');
    if (glob(backups_dir() . '/backup-auto-' . $today . '-*.zip')) {
        backup_cleanup_retention();
        return null;
    }
    $name = backup_create('auto');
    backup_cleanup_retention();
    return $name;
}

function backup_list(): array
{
    $out = [];
    foreach (glob(backups_dir() . '/backup-*.zip') ?: [] as $file) {
        $name = basename($file);
        $out[] = [
            'name' => $name,
            'type' => backup_type($name),
            'size' => human_size((int) filesize($file)),
            'date' => (new DateTimeImmutable('@' . filemtime($file)))->setTimezone(app_timezone())->format('d-m-Y H:i'),
            'ts' => filemtime($file),
        ];
    }
    usort($out, static fn($a, $b) => $b['ts'] <=> $a['ts']);
    return $out;
}

/** Splitst een SQL-dump in losse statements, met respect voor tekst tussen quotes. */
function backup_split_sql(string $sql): array
{
    $out = [];
    $buf = '';
    $len = strlen($sql);
    $quote = null;
    for ($i = 0; $i < $len; $i++) {
        $c = $sql[$i];
        if ($quote !== null) {
            $buf .= $c;
            if ($c === '\\' && $i + 1 < $len) { $buf .= $sql[++$i]; continue; }
            if ($c === $quote) {
                if ($i + 1 < $len && $sql[$i + 1] === $quote) { $buf .= $sql[++$i]; continue; }
                $quote = null;
            }
            continue;
        }
        if ($c === "'" || $c === '"' || $c === '`') { $quote = $c; $buf .= $c; continue; }
        if ($c === '-' && $i + 1 < $len && $sql[$i + 1] === '-' && ($buf === '' || trim($buf) === '' || $sql[$i - 1] === "\n")) {
            $end = strpos($sql, "\n", $i);
            $i = $end === false ? $len : $end;
            continue;
        }
        if ($c === ';') {
            if (trim($buf) !== '') $out[] = trim($buf);
            $buf = '';
            continue;
        }
        $buf .= $c;
    }
    if (trim($buf) !== '') $out[] = trim($buf);
    return $out;
}

/**
 * Zet een back-up terug. Maakt eerst een veiligheidsback-up.
 * $withFiles: ook de app-bestanden terugzetten (config.php en storage blijven ongemoeid).
 */
function backup_restore(string $path, bool $withFiles = false): array
{
    @set_time_limit(900);
    ignore_user_abort(true);
    $safety = backup_create('voor-herstel');

    $tmp = storage_root() . '/tmp-restore-' . bin2hex(random_bytes(6));
    @mkdir($tmp, 0775, true);
    try {
        $zip = new ZipArchive();
        if ($zip->open($path) !== true) {
            throw new RuntimeException('Het back-upbestand kon niet geopend worden.');
        }
        if (!$zip->extractTo($tmp)) {
            $zip->close();
            throw new RuntimeException('Het back-upbestand kon niet uitgepakt worden.');
        }
        $zip->close();
        if (!is_file($tmp . '/database.sql')) {
            throw new RuntimeException('Deze back-up bevat geen database.sql.');
        }
        $statements = backup_split_sql((string) file_get_contents($tmp . '/database.sql'));
        $pdo = db();
        $pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
        $count = 0;
        try {
            foreach ($statements as $stmt) {
                $pdo->exec($stmt);
                $count++;
            }
        } finally {
            $pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
        }

        $files = 0;
        if ($withFiles) {
            // Nieuw formaat: files/…; oud formaat (update-back-up): bestanden in de root.
            $root = is_dir($tmp . '/files') ? $tmp . '/files' : $tmp;
            if (is_file($root . '/index.php')) {
                copy_tree($root, APP_ROOT, array_merge(update_skip_names(), ['database.sql', 'files']), $files);
            }
        }
        return ['statements' => $count, 'files' => $files, 'safety' => $safety];
    } finally {
        rrmdir($tmp);
    }
}
