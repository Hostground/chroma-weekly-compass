<?php
declare(strict_types=1);

/*
 * Gebundelde meldingen ("digest").
 *
 * Wanneer een planner een taak toewijst, gaat er niet meteen een e-mail de deur uit.
 * De taak komt in een wachtrij met een verzendmoment van nu + 1 uur. Voegt de planner
 * binnen dat uur nog taken toe voor dezelfde medewerker, dan gaan die mee in hetzelfde
 * bericht. Enkel taken die dan nog niet bevestigd zijn, worden gemeld.
 *
 * In elke e-mail staat per taak een directe bevestigingslink (één klik, zonder aanmelden).
 */

/** Aantal minuten dat gewacht wordt voor er een bericht vertrekt. */
function digest_delay_minutes(): int
{
    $minutes = (int) config('digest.delay_minutes', 60);
    return $minutes > 0 ? $minutes : 60;
}

/** Maakt de wachtrijtabel aan als die nog niet bestaat (eenmalig per request). */
function ensure_digest_tables(): void
{
    static $done = false;
    if ($done) {
        return;
    }
    $done = true;
    try {
        db_run("CREATE TABLE IF NOT EXISTS notification_queue (
  id CHAR(36) NOT NULL PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  task_id CHAR(36) NOT NULL,
  send_after DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY notification_queue_unique (user_id, task_id),
  KEY notification_queue_due_idx (send_after),
  CONSTRAINT notification_queue_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT notification_queue_task_fk FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } catch (Throwable) {
        // Tabel bestaat al of de database is nog niet klaar.
    }
    try {
        db_run("CREATE TABLE IF NOT EXISTS confirmation_queue (
  id CHAR(36) NOT NULL PRIMARY KEY,
  confirmer_id CHAR(36) NOT NULL,
  task_id CHAR(36) NOT NULL,
  send_after DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY confirmation_queue_unique (confirmer_id, task_id),
  KEY confirmation_queue_due_idx (send_after),
  CONSTRAINT confirmation_queue_task_fk FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } catch (Throwable) {
    }
    ensure_digest_template();
    ensure_confirm_digest_template();
}

/** Minuten dat bevestigingen gebundeld worden. */
function confirm_delay_minutes(): int
{
    $minutes = (int) config('digest.confirm_delay_minutes', 15);
    return $minutes > 0 ? $minutes : 15;
}

function ensure_confirm_digest_template(): void
{
    try {
        db_run(
            "INSERT IGNORE INTO email_templates (`key`, category, display_name, subject, body) VALUES (?,?,?,?,?)",
            [
                'task_confirmed_digest',
                'task',
                'Taken bevestigd (overzicht)',
                '{{naam}} heeft {{aantal}} taken bevestigd',
                "{{naam}} heeft {{aantal}} taken bevestigd:\n\n{{takenlijst}}\n{{link}}",
            ]
        );
    } catch (Throwable) {
    }
}

/** Zet een bevestiging in de wachtrij; loopt er al een batch voor deze medewerker, dan sluit ze daarbij aan. */
function queue_confirmation(string $taskId, string $confirmerId): void
{
    if ($taskId === '' || $confirmerId === '') {
        return;
    }
    ensure_digest_tables();
    try {
        $pending = db_one('SELECT MIN(send_after) AS first_due FROM confirmation_queue WHERE confirmer_id = ?', [$confirmerId]);
        $sendAfter = $pending['first_due'] ?? null;
        if (!$sendAfter) {
            $sendAfter = (new DateTimeImmutable('now', new DateTimeZone('UTC')))
                ->modify('+' . confirm_delay_minutes() . ' minutes')
                ->format('Y-m-d H:i:s');
        }
        db_run(
            'INSERT INTO confirmation_queue (id, confirmer_id, task_id, send_after) VALUES (?,?,?,?)
             ON DUPLICATE KEY UPDATE send_after = VALUES(send_after)',
            [uuid(), $confirmerId, $taskId, $sendAfter]
        );
    } catch (Throwable) {
    }
}

/** Verstuurt gebundelde bevestigingen naar de planners. Geeft het aantal verstuurde e-mails terug. */
function confirm_digest_process_due(): int
{
    ensure_digest_tables();
    $settings = app_settings();
    $emails = 0;
    $due = db_all('SELECT DISTINCT confirmer_id FROM confirmation_queue WHERE send_after <= UTC_TIMESTAMP()');
    if (!$due) {
        return 0;
    }
    $planners = db_all("SELECT u.id, u.email, u.full_name FROM users u JOIN user_roles r ON r.user_id = u.id WHERE r.role IN ('admin','planner') AND u.deactivated_at IS NULL GROUP BY u.id, u.email, u.full_name");
    foreach ($due as $row) {
        $cid = (string) $row['confirmer_id'];
        $tasks = db_all(
            'SELECT t.* FROM confirmation_queue q JOIN tasks t ON t.id = q.task_id
             WHERE q.confirmer_id = ? AND q.send_after <= UTC_TIMESTAMP() AND t.confirmed_at IS NOT NULL
             ORDER BY t.starts_at ASC',
            [$cid]
        );
        db_run('DELETE FROM confirmation_queue WHERE confirmer_id = ? AND send_after <= UTC_TIMESTAMP()', [$cid]);
        $confirmer = db_one('SELECT id, email, full_name FROM users WHERE id = ?', [$cid]);
        if ($confirmer && $tasks) {
            telegram_notify_confirms((string) $confirmer['full_name'], $tasks);
        }
        if (!$confirmer || !$tasks || !$settings['notify_on_confirm']) {
            continue;
        }
        if (count($tasks) === 1) {
            $vars = task_mail_vars($tasks[0], $confirmer, $settings);
            $key = 'task_confirmed';
        } else {
            $list = '';
            foreach ($tasks as $t) {
                $list .= '• ' . $t['title'] . ' – ' . nl_date($t['starts_at']) . (task_is_all_day($t) ? '' : ' ' . nl_time($t['starts_at'])) . "\n";
            }
            $vars = [
                'naam' => (string) $confirmer['full_name'],
                'aantal' => (string) count($tasks),
                'takenlijst' => $list,
                'bedrijf' => $settings['company_name'],
                'link' => base_url('/?page=planning'),
            ];
            $key = 'task_confirmed_digest';
        }
        foreach ($planners as $p) {
            if ($p['id'] === $cid) {
                continue;
            }
            if (user_wants_channel((string) $p['id'], 'confirms', 'push')) {
                $e2 = null;
                try { send_push((string) $p['id'], 'Taak bevestigd door ' . $confirmer['full_name'], count($tasks) === 1 ? (string) $tasks[0]['title'] : count($tasks) . ' taken bevestigd', ['path' => '/?page=planning'], $e2); } catch (Throwable) {}
            }
            if (empty($p['email']) || !user_wants_channel((string) $p['id'], 'confirms', 'email')) {
                continue;
            }
            $err = null;
            if (send_template_mail($key, (string) $p['email'], (string) $p['full_name'], $vars, $err)) {
                $emails++;
            }
        }
    }
    return $emails;
}

/** Zorgt dat het sjabloon voor het gebundelde bericht bestaat. */
function ensure_digest_template(): void
{
    try {
        $exists = db_one("SELECT `key` FROM email_templates WHERE `key` = 'task_digest'");
        if ($exists) {
            return;
        }
        db_run(
            "INSERT IGNORE INTO email_templates (`key`, category, display_name, subject, body) VALUES (?,?,?,?,?)",
            [
                'task_digest',
                'task',
                'Nieuwe taken (overzicht)',
                'Nieuwe taken op je planning ({{aantal}})',
                "Hallo {{naam}},\n\nEr staan {{aantal}} nieuwe taken op je planning:\n\n{{takenlijst}}\nMet vriendelijke groet,\n{{bedrijf}}",
            ]
        );
    } catch (Throwable) {
        // Niet blokkerend.
    }
}

/* ---------------------------------------------------------------------------
 * Bevestigen met één klik
 * ------------------------------------------------------------------------- */

/** Geheime sleutel voor de bevestigingslinks. Wordt automatisch aangemaakt. */
function confirm_secret(): string
{
    static $secret = null;
    if ($secret !== null) {
        return $secret;
    }
    $fromConfig = (string) config('app_secret', '');
    if ($fromConfig !== '') {
        return $secret = $fromConfig;
    }
    try {
        $row = db_one('SELECT confirm_secret FROM app_settings WHERE id = 1');
        $value = trim((string) ($row['confirm_secret'] ?? ''));
        if ($value === '') {
            $value = bin2hex(random_bytes(32));
            db_run('UPDATE app_settings SET confirm_secret = ? WHERE id = 1', [$value]);
        }
        return $secret = $value;
    } catch (Throwable) {
        // Laatste redmiddel: afgeleid van de configuratie (blijft stabiel per installatie).
        return $secret = hash('sha256', (string) config('base_url', '') . '|' . (string) config('db.name', '') . '|' . (string) config('db.user', ''));
    }
}

function confirm_token(string $taskId, string $userId): string
{
    return substr(hash_hmac('sha256', $taskId . '|' . $userId, confirm_secret()), 0, 32);
}

function confirm_token_valid(string $taskId, string $userId, string $token): bool
{
    return hash_equals(confirm_token($taskId, $userId), $token);
}

/** Directe bevestigingslink voor in een e-mail. */
function confirm_link(string $taskId, string $userId): string
{
    return base_url('/confirm.php?t=' . rawurlencode($taskId) . '&u=' . rawurlencode($userId) . '&k=' . confirm_token($taskId, $userId));
}

/**
 * Bevestigt een taak via de e-maillink.
 * Geeft terug: ['ok' => bool, 'message' => string, 'title' => string]
 */
function confirm_task_by_link(string $taskId, string $userId, string $token): array
{
    if ($taskId === '' || $userId === '' || !confirm_token_valid($taskId, $userId, $token)) {
        return ['ok' => false, 'message' => 'Deze link is niet geldig of verlopen.', 'title' => ''];
    }
    $task = db_one('SELECT * FROM tasks WHERE id = ?', [$taskId]);
    if (!$task) {
        return ['ok' => false, 'message' => 'Deze taak bestaat niet meer.', 'title' => ''];
    }
    if (!is_task_assignee($task, $userId)) {
        return ['ok' => false, 'message' => 'Deze taak staat niet meer op jouw naam.', 'title' => (string) $task['title']];
    }
    if ($task['confirmed_at'] !== null || assignee_has_confirmed($task, $userId)) {
        return ['ok' => true, 'message' => 'Deze taak was al bevestigd.', 'title' => (string) $task['title']];
    }
    confirm_task_assignee($task, $userId);
    $user = db_one('SELECT id, email, full_name FROM users WHERE id = ?', [$userId]);
    if ($user) {
        try {
            notify_confirmation($task, $user);
        } catch (Throwable) {
        }
        try {
            notif_task_confirmed($task, $userId);
        } catch (Throwable) {
        }
    }
    return ['ok' => true, 'message' => 'Bedankt, je taak is bevestigd.', 'title' => (string) $task['title']];
}

/* ---------------------------------------------------------------------------
 * Wachtrij
 * ------------------------------------------------------------------------- */

/** Zet een toegewezen taak in de wachtrij; het bericht vertrekt een uur later. */
function queue_task_notification(string $taskId, ?string $userId): void
{
    if (!$userId || $taskId === '') {
        return;
    }
    if (!(app_settings()['notify_on_assign'] ?? true) || !user_wants($userId, 'assign')) {
        return;
    }
    ensure_digest_tables();
    try {
        // Loopt er al een batch voor deze medewerker? Dan hangen we de taak aan hetzelfde moment.
        $pending = db_one('SELECT MIN(send_after) AS first_due FROM notification_queue WHERE user_id = ?', [$userId]);
        $sendAfter = $pending['first_due'] ?? null;
        if (!$sendAfter) {
            $sendAfter = (new DateTimeImmutable('now', new DateTimeZone('UTC')))
                ->modify('+' . digest_delay_minutes() . ' minutes')
                ->format('Y-m-d H:i:s');
        }
        db_run(
            'INSERT INTO notification_queue (id, user_id, task_id, send_after) VALUES (?,?,?,?)
             ON DUPLICATE KEY UPDATE send_after = VALUES(send_after)',
            [uuid(), $userId, $taskId, $sendAfter]
        );
    } catch (Throwable) {
        // De wachtrij mag nooit het opslaan van een taak blokkeren.
    }
}

/** Haalt de taak uit de wachtrij, bijvoorbeeld na een bevestiging. */
function unqueue_task(string $taskId, ?string $userId = null): void
{
    try {
        if ($userId) {
            db_run('DELETE FROM notification_queue WHERE task_id = ? AND user_id = ?', [$taskId, $userId]);
        } else {
            db_run('DELETE FROM notification_queue WHERE task_id = ?', [$taskId]);
        }
    } catch (Throwable) {
    }
}

/* ---------------------------------------------------------------------------
 * Verzenden (aangeroepen door cron.php)
 * ------------------------------------------------------------------------- */

/** Regel per taak in het overzicht, met directe bevestigingslink. */
function digest_task_line(array $task, string $userId): string
{
    $line = '• ' . $task['title'] . "\n";
    $line .= '  ' . nl_date($task['starts_at']) . (task_is_all_day($task) ? '' : ' om ' . nl_time($task['starts_at'])) . "\n";
    if (!empty($task['address'])) {
        $line .= '  ' . $task['address'] . "\n";
    }
    $line .= '  Taak bevestigen: ' . confirm_link((string) $task['id'], $userId) . "\n";
    return $line . "\n";
}

/** Zorgt dat een bevestigingslink altijd in het bericht staat, ook bij oude sjablonen. */
function digest_append_confirm(string $body, string $link): string
{
    if (str_contains($body, $link)) {
        return $body;
    }
    return rtrim($body) . "\n\nBevestig deze taak meteen met één klik:\n" . $link . "\n";
}

/**
 * Verwerkt alle wachtrij-items die aan de beurt zijn.
 * Geeft een kort verslag terug.
 */
function digest_process_due(): array
{
    ensure_digest_tables();
    $settings = app_settings();
    $report = ['users' => 0, 'tasks' => 0, 'emails' => 0, 'pushes' => 0, 'skipped' => 0];

    $due = db_all('SELECT DISTINCT user_id FROM notification_queue WHERE send_after <= UTC_TIMESTAMP()');
    foreach ($due as $row) {
        $userId = (string) $row['user_id'];
        $user = db_one('SELECT id, email, full_name FROM users WHERE id = ? AND deactivated_at IS NULL', [$userId]);

        // Enkel taken die nog op naam van deze medewerker staan en nog niet bevestigd zijn.
        $tasks = db_all(
            'SELECT t.* FROM notification_queue q
             JOIN tasks t ON t.id = q.task_id
             WHERE q.user_id = ? AND q.send_after <= UTC_TIMESTAMP()
               AND (t.assignee_id = q.user_id OR EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id AND ta.user_id = q.user_id))
               AND t.confirmed_at IS NULL
               AND NOT EXISTS (SELECT 1 FROM task_assignees tc WHERE tc.task_id = t.id AND tc.user_id = q.user_id AND tc.confirmed_at IS NOT NULL)
             ORDER BY t.starts_at ASC',
            [$userId]
        );

        db_run('DELETE FROM notification_queue WHERE user_id = ? AND send_after <= UTC_TIMESTAMP()', [$userId]);

        if (!$user || count($tasks) === 0) {
            $report['skipped']++;
            continue;
        }

        $report['users']++;
        $report['tasks'] += count($tasks);
        $name = (string) ($user['full_name'] ?? '');
        $err = null;
        $wEmail = !empty($user['email']) && user_wants_channel($userId, 'assign', 'email');
        $wPush = user_wants_channel($userId, 'assign', 'push');
        if (user_wants_channel($userId, 'assign', 'telegram') && function_exists('telegram_configured') && telegram_configured()) {
            $chat = telegram_user_chat($userId);
            if ($chat !== '') {
                $tg = count($tasks) === 1 ? '🗓️ <b>Nieuwe taak</b>' : '🗓️ <b>' . count($tasks) . ' nieuwe taken</b>';
                foreach (array_slice($tasks, 0, 8) as $t) {
                    $when = $t['starts_at'] ? nl_date($t['starts_at']) . (task_is_all_day($t) ? '' : ' ' . nl_time($t['starts_at'])) . ' – ' : '';
                    $tg .= "\n• " . tg_escape($when) . tg_escape((string) $t['title']);
                }
                if (count($tasks) === 1) {
                    $cl = confirm_link((string) $tasks[0]['id'], $userId);
                    $tg .= $cl ? "\n\nBevestig met één klik:\n" . tg_escape($cl) : "\n" . base_url('/?page=planning');
                } else {
                    $tg .= "\n\nBevestig met één klik:";
                    foreach (array_slice($tasks, 0, 8) as $t) {
                        $cl = confirm_link((string) $t['id'], $userId);
                        if ($cl) $tg .= "\n• " . tg_escape((string) $t['title']) . ":\n" . tg_escape($cl);
                    }
                }
                $e2 = null; try { telegram_send($chat, $tg, $e2); } catch (Throwable) {}
            }
        }

        if (count($tasks) === 1) {
            $task = $tasks[0];
            $vars = task_mail_vars($task, $user, $settings);
            $link = confirm_link((string) $task['id'], $userId);
            $vars['bevestig_link'] = $link;
            $template = email_template('task_assigned');
            if ($wEmail && $template && $template['enabled']) {
                $rendered = render_template($template, $vars);
                $body = digest_append_confirm($rendered['body'], $link);
                if (send_mail((string) $user['email'], $name, $rendered['subject'], $body, $err, ['task_id' => (string) $task['id'], 'recipient_id' => $userId])) {
                    $report['emails']++;
                }
            }
            $sent = !$wPush ? 0 : send_push($userId, 'Nieuwe taak: ' . $task['title'], task_push_body($task), ['taskId' => (string) $task['id']], $err);
            $report['pushes'] += $sent;
            continue;
        }

        $list = '';
        foreach ($tasks as $task) {
            $list .= digest_task_line($task, $userId);
        }
        $vars = [
            'naam' => $name,
            'aantal' => (string) count($tasks),
            'takenlijst' => $list,
            'bedrijf' => $settings['company_name'],
            'link' => base_url('/?page=planning'),
        ];
        $template = email_template('task_digest');
        if ($wEmail && $template && $template['enabled']) {
            $rendered = render_template($template, $vars);
            $body = $rendered['body'];
            if (!str_contains((string) $template['body'], '{{takenlijst}}')) {
                $body = rtrim($body) . "\n\n" . $list;
            }
            if (send_mail((string) $user['email'], $name, $rendered['subject'], $body, $err, ['recipient_id' => $userId])) {
                $report['emails']++;
            }
        }
        $pushLines = [];
        foreach (array_slice($tasks, 0, 4) as $t) {
            $pushLines[] = '• ' . ($t['starts_at'] ? nl_date($t['starts_at']) . (task_is_all_day($t) ? '' : ' ' . nl_time($t['starts_at'])) . ' – ' : '') . $t['title'];
        }
        if (count($tasks) > 4) {
            $pushLines[] = '+ ' . (count($tasks) - 4) . ' meer';
        }
        $sent = !$wPush ? 0 : send_push(
            $userId,
            count($tasks) . ' nieuwe taken op je planning',
            implode("\n", $pushLines),
            ['path' => '/?page=planning'],
            $err
        );
        $report['pushes'] += $sent;
    }

    return $report;
}
