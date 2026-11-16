<?php
declare(strict_types=1);

/**
 * Bijwerken van de toepassing via een geüploade zip.
 * Elke update is een "taak" met een eigen map in storage/updates/<id>/:
 *   package.zip  het geüploade pakket
 *   log.jsonl    regel per regel het verloop (live log)
 *   state.json   huidige stap en percentage
 */

function storage_root(): string
{
    $dir = APP_ROOT . '/storage';
    if (!is_dir($dir)) {
        @mkdir($dir, 0775, true);
    }
    return $dir;
}

function update_jobs_dir(): string
{
    $dir = storage_root() . '/updates';
    if (!is_dir($dir)) {
        @mkdir($dir, 0775, true);
    }
    return $dir;
}

function backups_dir(): string
{
    $dir = storage_root() . '/backups';
    if (!is_dir($dir)) {
        @mkdir($dir, 0775, true);
    }
    return $dir;
}

function update_job_dir(string $jobId): ?string
{
    if (!preg_match('/^[a-f0-9\-]{36}$/', $jobId)) {
        return null;
    }
    $dir = update_jobs_dir() . '/' . $jobId;
    return is_dir($dir) ? $dir : null;
}

function app_version(): string
{
    $file = APP_ROOT . '/version.php';
    if (!is_file($file)) {
        return '—';
    }
    $data = @include $file;
    return is_array($data) ? (string) ($data['version'] ?? '—') : '—';
}

function update_log(string $dir, string $message, string $level = 'info'): void
{
    $line = json_encode([
        'time' => (new DateTimeImmutable('now', app_timezone()))->format('H:i:s'),
        'level' => $level,
        'text' => $message,
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    file_put_contents($dir . '/log.jsonl', $line . "\n", FILE_APPEND | LOCK_EX);
}

function update_state(string $dir, array $patch): void
{
    $state = update_read_state($dir);
    file_put_contents($dir . '/state.json', json_encode(array_merge($state, $patch), JSON_UNESCAPED_UNICODE), LOCK_EX);
}

function update_read_state(string $dir): array
{
    $raw = @file_get_contents($dir . '/state.json');
    $data = $raw ? json_decode($raw, true) : null;
    return is_array($data) ? $data : ['status' => 'wachten', 'step' => '', 'percent' => 0];
}

function update_read_log(string $dir, int $from = 0): array
{
    $raw = @file_get_contents($dir . '/log.jsonl');
    if ($raw === false || $raw === '') {
        return [];
    }
    $lines = array_values(array_filter(explode("\n", trim($raw)), static fn($l) => $l !== ''));
    $out = [];
    foreach (array_slice($lines, $from) as $line) {
        $row = json_decode($line, true);
        if (is_array($row)) {
            $out[] = $row;
        }
    }
    return $out;
}

/** Bestanden en mappen die nooit overschreven of meegenomen worden. */
function update_skip_names(): array
{
    return ['config.php', 'storage', '.git', '.htpasswd'];
}

function rrmdir(string $dir): void
{
    if (!is_dir($dir)) {
        @unlink($dir);
        return;
    }
    $items = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS),
        RecursiveIteratorIterator::CHILD_FIRST
    );
    foreach ($items as $item) {
        $item->isDir() ? @rmdir($item->getPathname()) : @unlink($item->getPathname());
    }
    @rmdir($dir);
}

function human_size(int $bytes): string
{
    $units = ['B', 'KB', 'MB', 'GB'];
    $i = 0;
    $value = (float) $bytes;
    while ($value >= 1024 && $i < count($units) - 1) {
        $value /= 1024;
        $i++;
    }
    return ($i === 0 ? (string) (int) $value : number_format($value, 1, ',', '.')) . ' ' . $units[$i];
}

/**
 * Maakt een SQL-dump van de hele database (structuur + inhoud) in de werkmap
 * van de update-taak. Bij problemen wordt er gelogd en null teruggegeven,
 * zodat de update doorgaat met de bestandsback-up alleen.
 */
function dump_database(string $jobDir): ?string
{
    try {
        $pdo = db();
        $tables = $pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
        if (!$tables) {
            update_log($jobDir, 'Database is leeg; er is geen databasedump nodig.');
            return null;
        }
        $path = $jobDir . '/database.sql';
        $fh = fopen($path, 'w');
        if ($fh === false) {
            throw new RuntimeException('Dumpbestand kon niet geschreven worden.');
        }
        fwrite($fh, "-- Werkplanning back-up — database\n");
        fwrite($fh, "-- Gemaakt op " . (new DateTimeImmutable('now', app_timezone()))->format('Y-m-d H:i:s') . "\n\n");
        fwrite($fh, "SET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS = 0;\n\n");

        foreach ($tables as $table) {
            $table = (string) $table;
            $safe = '`' . str_replace('`', '``', $table) . '`';
            $create = $pdo->query('SHOW CREATE TABLE ' . $safe)->fetch();
            fwrite($fh, '-- Tabel: ' . $table . "\n");
            fwrite($fh, 'DROP TABLE IF EXISTS ' . $safe . ";\n");
            fwrite($fh, (string) ($create['Create Table'] ?? '') . ";\n\n");

            $stmt = $pdo->query('SELECT * FROM ' . $safe);
            $batch = [];
            $total = 0;
            while (($row = $stmt->fetch(PDO::FETCH_ASSOC)) !== false) {
                $values = implode(', ', array_map(
                    static fn($v) => $v === null ? 'NULL' : $pdo->quote((string) $v),
                    array_values($row)
                ));
                $batch[] = '(' . $values . ')';
                $total++;
                if (count($batch) >= 50) {
                    fwrite($fh, 'INSERT INTO ' . $safe . ' VALUES ' . implode(",\n  ", $batch) . ";\n");
                    $batch = [];
                }
            }
            if ($batch) {
                fwrite($fh, 'INSERT INTO ' . $safe . ' VALUES ' . implode(",\n  ", $batch) . ";\n");
            }
            if ($total > 0) {
                fwrite($fh, '-- ' . $total . ' rijen\n');
            }
            fwrite($fh, "\n");
        }
        fwrite($fh, "SET FOREIGN_KEY_CHECKS = 1;\n");
        fclose($fh);
        update_log($jobDir, 'Databasedump gemaakt (' . count($tables) . ' tabellen, ' . human_size((int) filesize($path)) . ').', 'ok');
        return $path;
    } catch (Throwable $e) {
        update_log($jobDir, 'Databasedump is mislukt: ' . $e->getMessage() . ' De update gaat verder met alleen de bestandsback-up.', 'error');
        return null;
    }
}

/** Maakt een zip met de huidige bestanden én de database (zonder config.php en storage). */
function make_backup(string $jobDir): string
{
    $name = 'backup-' . (new DateTimeImmutable('now', app_timezone()))->format('Ymd-His') . '.zip';
    $path = backups_dir() . '/' . $name;
    update_state($jobDir, ['step' => 'Database back-uppen', 'percent' => 40]);
    $dump = dump_database($jobDir);

    $zip = new ZipArchive();
    if ($zip->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
        throw new RuntimeException('De back-up kon niet aangemaakt worden. Controleer de schrijfrechten van de map storage.');
    }
    $skip = update_skip_names();
    $count = 0;
    $items = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator(APP_ROOT, FilesystemIterator::SKIP_DOTS),
        RecursiveIteratorIterator::SELF_FIRST
    );
    foreach ($items as $item) {
        /** @var SplFileInfo $item */
        $relative = ltrim(str_replace('\\', '/', substr($item->getPathname(), strlen(APP_ROOT))), '/');
        $top = explode('/', $relative)[0];
        if (in_array($top, $skip, true)) {
            continue;
        }
        if ($item->isDir()) {
            $zip->addEmptyDir($relative);
        } else {
            $zip->addFile($item->getPathname(), $relative);
            $count++;
        }
    }
    if ($dump !== null) {
        $zip->addFile($dump, 'database.sql');
    }
    $zip->close();
    update_log($jobDir, 'Back-up gemaakt: ' . $name . ' (' . $count . ' bestanden' . ($dump !== null ? ' + database' : '') . ', ' . human_size((int) filesize($path)) . ').', 'ok');
    return $name;
}

function list_backups(): array
{
    $out = [];
    foreach (glob(backups_dir() . '/*.zip') ?: [] as $file) {
        $out[] = [
            'name' => basename($file),
            'size' => human_size((int) filesize($file)),
            'date' => (new DateTimeImmutable('@' . filemtime($file)))->setTimezone(app_timezone())->format('d-m-Y H:i'),
        ];
    }
    usort($out, static fn($a, $b) => strcmp($b['name'], $a['name']));
    return $out;
}

/** Zoekt de map in het uitgepakte pakket waarin index.php staat. */
function update_package_root(string $dir): ?string
{
    if (is_file($dir . '/index.php')) {
        return $dir;
    }
    foreach (glob($dir . '/*', GLOB_ONLYDIR) ?: [] as $sub) {
        if (is_file($sub . '/index.php')) {
            return $sub;
        }
    }
    return null;
}

function copy_tree(string $from, string $to, array $skipTop, int &$count): void
{
    $items = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($from, FilesystemIterator::SKIP_DOTS),
        RecursiveIteratorIterator::SELF_FIRST
    );
    foreach ($items as $item) {
        /** @var SplFileInfo $item */
        $relative = ltrim(str_replace('\\', '/', substr($item->getPathname(), strlen($from))), '/');
        $top = explode('/', $relative)[0];
        if (in_array($top, $skipTop, true)) {
            continue;
        }
        $target = $to . '/' . $relative;
        if ($item->isDir()) {
            if (!is_dir($target) && !@mkdir($target, 0775, true) && !is_dir($target)) {
                throw new RuntimeException('Map kon niet aangemaakt worden: ' . $relative);
            }
        } else {
            $parent = dirname($target);
            if (!is_dir($parent)) {
                @mkdir($parent, 0775, true);
            }
            if (!@copy($item->getPathname(), $target)) {
                throw new RuntimeException('Bestand kon niet geplaatst worden: ' . $relative);
            }
            $count++;
        }
    }
}

/** Voert de volledige update uit; schrijft verloop naar log en state. */
function run_update(string $jobDir): void
{
    $temp = $jobDir . '/uitgepakt';
    try {
        update_state($jobDir, ['status' => 'bezig', 'step' => 'Pakket controleren', 'percent' => 5]);
        update_log($jobDir, 'Update gestart. Huidige versie: ' . app_version() . '.');

        if (!class_exists('ZipArchive')) {
            throw new RuntimeException('De PHP-uitbreiding zip ontbreekt op deze server.');
        }
        $zip = new ZipArchive();
        if ($zip->open($jobDir . '/package.zip') !== true) {
            throw new RuntimeException('Het zip-bestand kon niet geopend worden.');
        }
        update_log($jobDir, 'Pakket bevat ' . $zip->numFiles . ' bestanden.');

        update_state($jobDir, ['step' => 'Pakket uitpakken', 'percent' => 15]);
        rrmdir($temp);
        @mkdir($temp, 0775, true);
        if (!$zip->extractTo($temp)) {
            $zip->close();
            throw new RuntimeException('Het pakket kon niet uitgepakt worden.');
        }
        $zip->close();

        $root = update_package_root($temp);
        if ($root === null) {
            throw new RuntimeException('Dit lijkt geen geldige update: index.php is niet gevonden in het pakket.');
        }
        $newVersion = '—';
        if (is_file($root . '/version.php')) {
            $data = @include $root . '/version.php';
            $newVersion = is_array($data) ? (string) ($data['version'] ?? '—') : '—';
        }
        update_log($jobDir, 'Pakket gecontroleerd. Nieuwe versie: ' . $newVersion . '.', 'ok');

        update_state($jobDir, ['step' => 'Back-up maken', 'percent' => 35]);
        update_log($jobDir, 'Back-up van de huidige versie wordt gemaakt…');
        $backup = make_backup($jobDir);

        update_state($jobDir, ['step' => 'Bestanden vervangen', 'percent' => 60]);
        $count = 0;
        copy_tree($root, APP_ROOT, update_skip_names(), $count);
        update_log($jobDir, $count . ' bestanden bijgewerkt. config.php en storage zijn ongemoeid gelaten.', 'ok');

        update_state($jobDir, ['step' => 'Database controleren', 'percent' => 80]);
        $schema = APP_ROOT . '/schema.sql';
        if (is_file($schema)) {
            $sql = (string) file_get_contents($schema);
            $sql = preg_replace('/^\s*--.*$/m', '', $sql);
            $parts = preg_split('/;\s*(?:\r?\n|$)/', $sql);
            $okCount = 0; $failCount = 0;
            foreach ($parts as $stmt) {
                $stmt = trim($stmt);
                if ($stmt === '') continue;
                try { db()->exec($stmt); $okCount++; }
                catch (Throwable $e) { $failCount++; update_log($jobDir, 'Databasestap overgeslagen: ' . $e->getMessage()); }
            }
            update_log($jobDir, "Databasestructuur gecontroleerd ($okCount stappen" . ($failCount ? ", $failCount overgeslagen" : '') . ').', 'ok');
        } else {
            update_log($jobDir, 'Geen schema.sql in het pakket; database ongewijzigd gelaten.');
        }

        update_state($jobDir, ['step' => 'Opruimen', 'percent' => 92]);
        rrmdir($temp);
        @unlink($jobDir . '/package.zip');
        update_log($jobDir, 'Tijdelijke bestanden verwijderd.');

        update_state($jobDir, [
            'status' => 'klaar',
            'step' => 'Klaar',
            'percent' => 100,
            'backup' => $backup,
            'version' => $newVersion,
        ]);
        update_log($jobDir, 'Update voltooid. De toepassing draait nu op versie ' . $newVersion . '.', 'ok');
    } catch (Throwable $ex) {
        rrmdir($temp);
        update_log($jobDir, $ex->getMessage(), 'error');
        update_log($jobDir, 'De update is gestopt. De back-up in storage/backups kan gebruikt worden om terug te zetten.', 'error');
        update_state($jobDir, ['status' => 'mislukt', 'step' => 'Mislukt', 'percent' => 100, 'error' => $ex->getMessage()]);
    }
}
