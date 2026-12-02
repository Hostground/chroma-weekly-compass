<?php
declare(strict_types=1);

/**
 * Vragen & berichten (chat) per taak + ongelezen-teller.
 */

const TASK_MSG_MAX_LEN = 2000;
const TASK_MSG_DELETE_WINDOW = 300; // 5 minuten

function ensure_task_message_tables(): void
{
    static $done = false;
    if ($done) {
        return;
    }
    $done = true;
    db_run(
        'CREATE TABLE IF NOT EXISTS task_messages (
            id CHAR(36) NOT NULL PRIMARY KEY,
            task_id CHAR(36) NOT NULL,
            user_id CHAR(36) NOT NULL,
            body TEXT NOT NULL,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            deleted_at DATETIME NULL,
            KEY task_messages_task_idx (task_id, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
    db_run(
        'CREATE TABLE IF NOT EXISTS task_message_reads (
            task_id CHAR(36) NOT NULL,
            user_id CHAR(36) NOT NULL,
            last_read_at DATETIME NOT NULL,
            PRIMARY KEY (task_id, user_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
}

/**
 * Pure regel: wie krijgt een melding bij een nieuw bericht op een taak?
 * Alle medewerkers van de taak + de planner die ze inplande + eerdere deelnemers in deze chat,
 * maar nooit de afzender zelf en zonder dubbele id's.
 *
 * @param array<string,mixed> $task
 * @param list<string> $assigneeIds
 * @param list<string> $participantIds
 * @return list<string>
 */
function task_message_recipients(array $task, array $assigneeIds, string $senderId, array $participantIds = []): array
{
    $ids = [];
    foreach ($assigneeIds as $id) {
        $s = trim((string) $id);
        if ($s !== '') $ids[$s] = true;
    }
    $creator = trim((string) ($task['created_by'] ?? ''));
    if ($creator !== '') $ids[$creator] = true;
    foreach ($participantIds as $id) {
        $s = trim((string) $id);
        if ($s !== '') $ids[$s] = true;
    }
    unset($ids[$senderId]);
    return array_keys($ids);
}

/**
 * Haalt alle unieke gebruikers op die eerder een bericht in deze taakchat stuurden.
 *
 * @return list<string>
 */
function task_thread_participant_ids(string $taskId): array
{
    ensure_task_message_tables();
    $rows = db_all(
        'SELECT DISTINCT user_id FROM task_messages WHERE task_id = ? AND deleted_at IS NULL',
        [$taskId]
    );
    return array_values(array_filter(array_map(
        static fn(array $r): string => trim((string) ($r['user_id'] ?? '')),
        $rows
    )));
}

/**
 * Pure regel: mag deze gebruiker dit bericht nu nog verwijderen?
 * Alleen eigen, niet-verwijderd bericht binnen 5 minuten na plaatsen.
 *
 * @param array<string,mixed> $msg
 */
function task_message_can_delete(array $msg, string $userId, int $nowTs): bool
{
    if ((string) ($msg['user_id'] ?? '') !== $userId) return false;
    if (!empty($msg['deleted_at'])) return false;
    $created = strtotime((string) ($msg['created_at'] ?? '') . ' UTC');
    if ($created === false) return false;
    return ($nowTs - $created) <= TASK_MSG_DELETE_WINDOW;
}

function task_messages_mark_read(string $taskId, string $userId): void
{
    ensure_task_message_tables();
    db_run(
        'INSERT INTO task_message_reads (task_id, user_id, last_read_at) VALUES (?, ?, UTC_TIMESTAMP())
         ON DUPLICATE KEY UPDATE last_read_at = UTC_TIMESTAMP()',
        [$taskId, $userId]
    );
}

/**
 * @param list<string> $taskIds
 * @return array<string,int>
 */
function task_unread_message_counts(array $taskIds, string $userId): array
{
    if (!$taskIds || $userId === '') return [];
    ensure_task_message_tables();
    $ph = implode(',', array_fill(0, count($taskIds), '?'));
    $params = array_merge([$userId, $userId], $taskIds);
    $rows = db_all(
        "SELECT m.task_id, COUNT(*) AS cnt
         FROM task_messages m
         LEFT JOIN task_message_reads r ON r.task_id = m.task_id AND r.user_id = ?
         WHERE m.deleted_at IS NULL
           AND m.user_id <> ?
           AND m.task_id IN ($ph)
           AND (r.last_read_at IS NULL OR m.created_at > r.last_read_at)
         GROUP BY m.task_id",
        $params
    );
    $out = [];
    foreach ($rows as $r) {
        $out[(string) $r['task_id']] = (int) $r['cnt'];
    }
    return $out;
}