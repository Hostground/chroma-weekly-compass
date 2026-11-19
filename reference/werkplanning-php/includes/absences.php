<?php
declare(strict_types=1);

/* 1.8.38: afwezigheid / verlof. Goedgekeurde afwezigheid blokkeert het toewijzen van taken. */

function ensure_absence_table(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    try {
        db_run("CREATE TABLE IF NOT EXISTS absences (
          id CHAR(36) NOT NULL PRIMARY KEY,
          user_id CHAR(36) NOT NULL,
          starts_at DATETIME NOT NULL,
          ends_at DATETIME NOT NULL,
          part ENUM('full','morning','afternoon','custom') NOT NULL DEFAULT 'full',
          reason VARCHAR(255) NULL,
          status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'approved',
          created_by CHAR(36) NULL,
          decided_by CHAR(36) NULL,
          decided_at DATETIME NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          KEY absences_user_idx (user_id, starts_at),
          KEY absences_range_idx (starts_at, ends_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } catch (Throwable) {
    }
    absence_approve_pending_once();
}

/* 1.10.27: geen goedkeuring meer; elke afwezigheid staat meteen vast. */
function absence_requires_approval(): bool
{
    return false;
}

/** 1.10.27: eenmalig bestaande aanvragen 'in afwachting' definitief maken (app_migrations-register). */
function absence_approve_pending_once(): void
{
    try {
        db_run("CREATE TABLE IF NOT EXISTS app_migrations (
            id VARCHAR(100) NOT NULL PRIMARY KEY,
            applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        $migration = '1.10.27-absence-no-approval';
        if (db_one('SELECT id FROM app_migrations WHERE id = ?', [$migration])) return;
        $pdo = db();
        $pdo->beginTransaction();
        $claimed = $pdo->prepare('INSERT IGNORE INTO app_migrations (id) VALUES (?)');
        $claimed->execute([$migration]);
        if ($claimed->rowCount() > 0) {
            db_run("UPDATE absences SET status = 'approved', decided_at = COALESCE(decided_at, UTC_TIMESTAMP()) WHERE status = 'pending'");
        }
        $pdo->commit();
    } catch (Throwable) {
        try { if (db()->inTransaction()) db()->rollBack(); } catch (Throwable) {}
    }
}

/** Bouwt UTC-start/einde uit datums en dagdeel. Geeft [startUtc, endUtc] of gooit een foutmelding. */
function absence_range(string $from, string $to, string $part, string $startT = '', string $endT = ''): array
{
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $from)) throw new InvalidArgumentException('Kies een begindatum.');
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $to)) $to = $from;
    if ($to < $from) throw new InvalidArgumentException('De einddatum ligt voor de begindatum.');
    $set = app_settings();
    $ds = sprintf('%02d:00', (int) ($set['day_start_hour'] ?? 7));
    $de = sprintf('%02d:00', (int) ($set['day_end_hour'] ?? 19));
    switch ($part) {
        case 'morning': $s = $from . 'T' . $ds; $e = $to . 'T12:00'; break;
        case 'afternoon': $s = $from . 'T12:00'; $e = $to . 'T' . $de; break;
        case 'custom':
            if (!preg_match('/^\d{2}:\d{2}$/', $startT) || !preg_match('/^\d{2}:\d{2}$/', $endT)) {
                throw new InvalidArgumentException('Kies een begin- en einduur.');
            }
            $s = $from . 'T' . $startT; $e = $to . 'T' . $endT; break;
        default:
            $s = $from . 'T00:00';
            $e = (new DateTimeImmutable($to))->modify('+1 day')->format('Y-m-d') . 'T00:00';
    }
    $su = local_to_utc($s);
    $eu = local_to_utc($e);
    if ($eu <= $su) throw new InvalidArgumentException('Het einde moet na het begin liggen.');
    return [$su, $eu];
}

/** Eerste goedgekeurde afwezigheid van een medewerker die overlapt met [start, end) in UTC. */
function absence_conflict(string $userId, string $startUtc, string $endUtc): ?array
{
    ensure_absence_table();
    try {
        return db_one(
            "SELECT * FROM absences WHERE user_id = ? AND status = 'approved' AND starts_at < ? AND ends_at > ? ORDER BY starts_at LIMIT 1",
            [$userId, $endUtc, $startUtc]
        );
    } catch (Throwable) {
        return null;
    }
}

function absence_label(array $a): string
{
    $s = utc_to_local($a['starts_at']);
    $e = utc_to_local($a['ends_at']);
    if (!$s || !$e) return '';
    if ($a['part'] === 'full') {
        $last = $e->modify('-1 minute');
        return $s->format('d-m-Y') === $last->format('d-m-Y') ? $s->format('d-m-Y') : $s->format('d-m-Y') . ' t/m ' . $last->format('d-m-Y');
    }
    return $s->format('d-m-Y H:i') . ' – ' . ($s->format('Y-m-d') === $e->format('Y-m-d') ? $e->format('H:i') : $e->format('d-m-Y H:i'));
}

/** Stopt het verzoek met een duidelijke foutmelding als één van de medewerkers afwezig is. */
function assert_assignees_available(array $userIds, string $startUtc, string $endUtc): void
{
    foreach (array_unique(array_filter($userIds)) as $uid) {
        $a = absence_conflict((string) $uid, $startUtc, $endUtc);
        if ($a) {
            json_error(notif_person_name((string) $uid) . ' is afwezig (' . absence_label($a) . '). Kies iemand anders of een ander moment.', 422);
        }
    }
}

function absence_row_out(array $a, array $names): array
{
    return [
        'id' => $a['id'],
        'user_id' => $a['user_id'],
        'user_name' => $names[$a['user_id']] ?? 'Onbekend',
        'starts_at' => utc_to_iso($a['starts_at']),
        'ends_at' => utc_to_iso($a['ends_at']),
        'part' => $a['part'],
        'reason' => $a['reason'],
        'status' => $a['status'],
        'label' => absence_label($a),
        'created_by' => $a['created_by'],
        'decided_by' => $a['decided_by'] ?? null,
        'decided_name' => !empty($a['decided_by']) ? ($names[$a['decided_by']] ?? '') : '',
        'decided_at' => utc_to_iso($a['decided_at'] ?? null),
        'from' => ($s = utc_to_local($a['starts_at'])) ? $s->format('Y-m-d') : null,
        'to' => ($e = utc_to_local($a['ends_at'])) ? ($a['part'] === 'full' ? $e->modify('-1 minute') : $e)->format('Y-m-d') : null,
        'start_time' => $s ? $s->format('H:i') : null,
        'end_time' => $e ? $e->format('H:i') : null,
    ];
}

/** 1.8.124: aantal openstaande aanvragen (voor de teller in het menu). */
function absence_pending_count(): int
{
    ensure_absence_table();
    try {
        return (int) (db_one("SELECT COUNT(*) AS n FROM absences WHERE status = 'pending' AND ends_at > UTC_TIMESTAMP()")['n'] ?? 0);
    } catch (Throwable) {
        return 0;
    }
}

/** Taken van de medewerker binnen de periode (die de afwezigheid in de weg staan). */
function absence_task_clashes(string $userId, string $startUtc, string $endUtc): array
{
    ensure_assignee_tables();
    return db_all(
        "SELECT t.id, t.title, t.starts_at, t.ends_at FROM tasks t
         WHERE t.status <> 'done' AND t.starts_at < ? AND t.ends_at > ?
           AND (t.assignee_id = ? OR EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id AND ta.user_id = ?))
         ORDER BY t.starts_at LIMIT 10",
        [$endUtc, $startUtc, $userId, $userId]
    );
}
