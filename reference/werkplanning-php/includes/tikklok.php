<?php
declare(strict_types=1);

/* Strobbo-tikklok (v1.8.71): per gebruiker aan te zetten via Team (recht 'tikklok').
   Strobbo laat niet meekijken in het venster, dus de medewerker bevestigt zelf in/uit.
   Na intikken loopt een timer in de bovenbalk; tikken daarop opent het venster om uit te tikken. */

const TIKKLOK_URL = 'https://clock.strobbo.com/KasteelHoeveWange';

function ensure_tikklok_table(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    db()->exec("CREATE TABLE IF NOT EXISTS clock_confirms (
        user_id CHAR(36) NOT NULL,
        day DATE NOT NULL,
        confirmed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        clocked_out_at DATETIME NULL,
        PRIMARY KEY (user_id, day)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $cols = array_column(db_all('SHOW COLUMNS FROM clock_confirms'), 'Field');
    if (!in_array('clocked_out_at', $cols, true)) {
        db_run('ALTER TABLE clock_confirms ADD COLUMN clocked_out_at DATETIME NULL');
    }
}

function tikklok_today(): string
{
    return (new DateTimeImmutable('now', app_timezone()))->format('Y-m-d');
}

function tikklok_iso(?string $utc): ?string
{
    return $utc ? str_replace(' ', 'T', $utc) . 'Z' : null;
}

/** Status van vandaag: ['in_at' => ISO|null, 'out_at' => ISO|null]. */
function tikklok_state(string $userId): array
{
    try {
        ensure_tikklok_table();
        $r = db_one('SELECT confirmed_at, clocked_out_at FROM clock_confirms WHERE user_id = ? AND day = ?', [$userId, tikklok_today()]);
    } catch (Throwable) {
        $r = null;
    }
    return ['in_at' => tikklok_iso($r['confirmed_at'] ?? null), 'out_at' => tikklok_iso($r['clocked_out_at'] ?? null)];
}

function tikklok_done_today(string $userId): bool
{
    return tikklok_state($userId)['in_at'] !== null;
}

function tikklok_confirm(string $userId): void
{
    ensure_tikklok_table();
    db_run('INSERT IGNORE INTO clock_confirms (user_id, day, confirmed_at) VALUES (?, ?, UTC_TIMESTAMP())', [$userId, tikklok_today()]);
}

function tikklok_clock_out(string $userId): void
{
    ensure_tikklok_table();
    tikklok_confirm($userId);
    db_run('UPDATE clock_confirms SET clocked_out_at = UTC_TIMESTAMP() WHERE user_id = ? AND day = ?', [$userId, tikklok_today()]);
}

/** Maakt het laatste in- of uittikken van vandaag ongedaan. */
function tikklok_undo(string $userId, string $action): void
{
    ensure_tikklok_table();
    if ($action === 'out') {
        db_run('UPDATE clock_confirms SET clocked_out_at = NULL WHERE user_id = ? AND day = ?', [$userId, tikklok_today()]);
    } else {
        db_run('DELETE FROM clock_confirms WHERE user_id = ? AND day = ? AND clocked_out_at IS NULL', [$userId, tikklok_today()]);
    }
}
