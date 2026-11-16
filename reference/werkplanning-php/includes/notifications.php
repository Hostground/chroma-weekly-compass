<?php
declare(strict_types=1);

/**
 * Notificaties in de app (belletje in de bovenbalk).
 * Alles wordt in de database bewaard, los van e-mail en pushmeldingen.
 */

function notif_person_name(?string $userId): string
{
    if (!$userId) {
        return 'Iemand';
    }
    $row = db_one('SELECT full_name, email FROM users WHERE id = ?', [$userId]);
    if (!$row) {
        return 'Iemand';
    }
    $name = trim((string) ($row['full_name'] ?? ''));
    return $name !== '' ? $name : (string) ($row['email'] ?? 'Iemand');
}

/** Id's van alle planners en beheerders. */
function notif_planner_ids(): array
{
    $rows = db_all("SELECT DISTINCT user_id FROM user_roles WHERE role IN ('admin','planner')");
    return array_map(static fn(array $r): string => (string) $r['user_id'], $rows);
}

/** Id's van alle actieve gebruikers. */
function notif_active_user_ids(): array
{
    $rows = db_all('SELECT id FROM users WHERE deactivated_at IS NULL');
    return array_map(static fn(array $r): string => (string) $r['id'], $rows);
}

function notif_add(string $recipientId, string $kind, string $title, string $body, string $actorName, ?string $taskId = null): void
{
    if ($recipientId === '') {
        return;
    }
    try {
        db_run(
            'INSERT INTO notifications (id, recipient_id, kind, title, body, actor_name, task_id) VALUES (?,?,?,?,?,?,?)',
            [uuid(), $recipientId, $kind, mb_substr($title, 0, 255), $body, mb_substr($actorName, 0, 255), $taskId]
        );
    } catch (Throwable) {
        // Notificaties mogen nooit een actie blokkeren.
    }
}

/** Nieuwe of toegewezen taak. */
function notif_task_created(array $task, ?string $actorId): void
{
    $actor = notif_person_name($actorId);
    $assignee = $task['assignee_id'] ? notif_person_name((string) $task['assignee_id']) : 'het team';
    $title = (string) $task['title'];

    if ($task['assignee_id']) {
        notif_add(
            (string) $task['assignee_id'],
            'task_new',
            'Nieuwe taak van ' . $actor,
            $actor . ' heeft "' . $title . '" aan je toegewezen.',
            $actor,
            (string) $task['id']
        );
    }

    foreach (notif_planner_ids() as $pid) {
        if ($pid === $actorId || $pid === ($task['assignee_id'] ?? null)) {
            continue;
        }
        notif_add(
            $pid,
            'task_new',
            'Nieuwe taak aangemaakt',
            $actor . ' heeft "' . $title . '" gepland voor ' . $assignee . '.',
            $actor,
            (string) $task['id']
        );
    }
}

/** Taak bevestigd door een medewerker. */
function notif_task_confirmed(array $task, ?string $actorId): void
{
    $actor = notif_person_name($actorId);
    foreach (notif_planner_ids() as $pid) {
        if ($pid === $actorId) {
            continue;
        }
        notif_add(
            $pid,
            'task_confirmed',
            $actor . ' heeft een taak bevestigd',
            $actor . ' bevestigde "' . $task['title'] . '".',
            $actor,
            (string) $task['id']
        );
    }
}

/** Eén of meerdere losse taken toegevoegd. */
function notif_todos_added(int $count, ?string $assignedTo, ?string $actorId): void
{
    if ($count < 1) {
        return;
    }
    $actor = notif_person_name($actorId);
    $label = $count === 1 ? '1 losse taak' : $count . ' losse taken';
    $title = $actor . ' heeft ' . $label . ' toegevoegd';

    if ($assignedTo) {
        notif_add($assignedTo, 'todo_added', $title, $actor . ' heeft ' . $label . ' aan jouw lijst toegevoegd.', $actor);
        foreach (notif_planner_ids() as $pid) {
            if ($pid === $actorId || $pid === $assignedTo) {
                continue;
            }
            notif_add($pid, 'todo_added', $title, $actor . ' heeft ' . $label . ' toegevoegd voor ' . notif_person_name($assignedTo) . '.', $actor);
        }
        return;
    }

    foreach (notif_active_user_ids() as $uid) {
        if ($uid === $actorId) {
            continue;
        }
        notif_add($uid, 'todo_added', $title, $actor . ' heeft ' . $label . ' aan de lijst van het team toegevoegd.', $actor);
    }
}
