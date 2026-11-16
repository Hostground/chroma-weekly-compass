<?php
/** Zorgt dat de tabel en het sjabloon voor herinneringen bestaan (ook na een update). */
function ensure_reminder_tables(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    db()->exec("CREATE TABLE IF NOT EXISTS task_reminders (
  id CHAR(36) NOT NULL PRIMARY KEY,
  task_id CHAR(36) NOT NULL,
  recipient_id CHAR(36) NULL,
  channel VARCHAR(16) NOT NULL DEFAULT 'email',
  sent_by CHAR(36) NULL,
  email_ok TINYINT(1) NOT NULL DEFAULT 0,
  push_ok TINYINT(1) NOT NULL DEFAULT 0,
  note VARCHAR(512) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY task_reminders_task_idx (task_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    try {
        db_run(
            "INSERT IGNORE INTO email_templates (`key`, category, display_name, subject, body) VALUES (?,?,?,?,?)",
            ['task_reminder', 'task', 'Herinnering', 'Herinnering: {{taak}}',
             "Hallo {{naam}},\n\nDenk eraan: {{taak}} staat gepland op {{datum}} om {{tijd}}.\n\nBevestig deze taak meteen met één klik:\n{{bevestig_link}}"]
        );
    } catch (Throwable) {
    }
}

if (!defined('REMINDER_COOLDOWN_SEC')) { define('REMINDER_COOLDOWN_SEC', 900); }
if (!defined('REMINDER_DAILY_MAX')) { define('REMINDER_DAILY_MAX', 3); }

/** Welke herinneringskanalen zijn op deze installatie beschikbaar. */
function reminder_channels(): array
{
    ensure_telegram_columns();
    return [
        'email' => true,
        'push' => push_configured(),
        'telegram' => telegram_configured(),
    ];
}

/**
 * 1.8.4: stuurt een herinnering voor één taak naar alle medewerkers die nog
 * niet bevestigd hebben. Gooit RuntimeException met (code = HTTP-status) bij een weigering.
 */
function send_task_reminder(array $task, string $channel, array $sender): array
{
    ensure_reminder_tables();
    ensure_telegram_columns();
    if (!in_array($channel, ['email', 'push', 'both', 'telegram'], true)) $channel = 'both';
    if (!empty($task['confirmed_at'])) throw new RuntimeException('Deze taak is al bevestigd.', 400);
    $open = [];
    foreach (task_assignee_confirmations($task) as $uid => $ok) { if (!$ok) $open[] = $uid; }
    if (!$open) throw new RuntimeException('Iedereen heeft deze taak al bevestigd.', 400);

    $stats = db_one(
        'SELECT TIMESTAMPDIFF(SECOND, MAX(created_at), UTC_TIMESTAMP()) AS ago,
                SUM(created_at >= UTC_TIMESTAMP() - INTERVAL 24 HOUR) AS today
         FROM task_reminders WHERE task_id = ?', [$task['id']]) ?? [];
    if ($stats['ago'] !== null && (int) $stats['ago'] < REMINDER_COOLDOWN_SEC) {
        $wait = (int) ceil((REMINDER_COOLDOWN_SEC - (int) $stats['ago']) / 60);
        throw new RuntimeException('Net al herinnerd. Wacht nog ' . $wait . ' min.', 429);
    }
    if ((int) ($stats['today'] ?? 0) >= REMINDER_DAILY_MAX) {
        throw new RuntimeException('Maximaal ' . REMINDER_DAILY_MAX . ' herinneringen per taak per 24 uur.', 429);
    }

    $settings = app_settings();
    $anyEmail = false; $anyPush = false; $anyTg = false; $notes = [];
    foreach ($open as $uid) {
        $a = db_one('SELECT id, email, full_name FROM users WHERE id = ?', [$uid]);
        if (!$a) continue;
        $name = (string) $a['full_name'];
        $emailOk = false; $pushOk = false; $tgOk = false;
        $uidS = (string) $a['id'];
        $offE = !user_wants_channel($uidS, 'reminder', 'email');
        $offP = !user_wants_channel($uidS, 'reminder', 'push');
        $offT = !user_wants_channel($uidS, 'reminder', 'telegram');
        if (($channel === 'email' || $channel === 'both') && $offE) $notes[] = $name . ': wil geen herinneringen per e-mail.';
        if (($channel === 'push' || $channel === 'both') && $offP) $notes[] = $name . ': wil geen pushherinneringen.';
        if ($channel === 'telegram' && $offT) $notes[] = $name . ': wil geen herinneringen via Telegram.';
        if (($channel === 'email' || $channel === 'both') && !$offE) {
            $err = null;
            if (empty($a['email'])) {
                $notes[] = $name . ': geen e-mailadres.';
            } else {
                $template = email_template('task_reminder');
                if (!$template || !$template['enabled']) {
                    $err = 'e-mailsjabloon staat uit';
                } else {
                    $r = render_template($template, task_mail_vars($task, $a, $settings));
                    $body = digest_append_confirm($r['body'], confirm_link((string) $task['id'], (string) $a['id']));
                    $emailOk = send_mail((string) $a['email'], $name, $r['subject'], $body, $err, ['task_id' => (string) $task['id'], 'recipient_id' => (string) $a['id']]);
                }
                if (!$emailOk) $notes[] = $name . ' e-mail: ' . ($err ?? 'mislukt');
            }
        }
        if (($channel === 'push' || $channel === 'both') && !$offP) {
            $err = null;
            $pushOk = send_push((string) $a['id'], 'Herinnering: ' . $task['title'], task_push_body($task), ['taskId' => $task['id']], $err) > 0;
            if (!$pushOk) $notes[] = $name . ' melding: ' . ($err ?? 'mislukt');
        }
        if ($channel === 'telegram' && !$offT) {
            $err = null;
            $chat = telegram_user_chat((string) $a['id']);
            $tgOk = $chat !== '' && telegram_send($chat, telegram_reminder_text($task, $a), $err);
            if (!$tgOk) $notes[] = $name . ' Telegram: ' . ($chat === '' ? 'niet gekoppeld' : ($err ?? 'mislukt'));
        }
        $anyEmail = $anyEmail || $emailOk; $anyPush = $anyPush || $pushOk; $anyTg = $anyTg || $tgOk;
        try {
            db_run('INSERT INTO task_reminders (id, task_id, recipient_id, channel, sent_by, email_ok, push_ok, note) VALUES (?,?,?,?,?,?,?,?)',
                [uuid(), $task['id'], $a['id'], $channel, $sender['id'], (int) $emailOk, (int) ($pushOk || $tgOk), null]);
        } catch (Throwable $e) {
            error_log('Herinnering loggen mislukt: ' . $e->getMessage());
        }
    }
    $note = $notes ? mb_substr(implode(' ', $notes), 0, 500) : '';
    return ['emailOk' => $anyEmail, 'pushOk' => $anyPush, 'telegramOk' => $anyTg,
            'ok' => $anyEmail || $anyPush || $anyTg, 'recipients' => count($open), 'note' => $note];
}

/** Laatste herinnering per taak: task_id => {created_at, channel}. */
function last_reminders(array $taskIds): array
{
    ensure_reminder_tables();
    $taskIds = array_values(array_filter(array_map('strval', $taskIds)));
    if (!$taskIds) return [];
    $in = implode(',', array_fill(0, count($taskIds), '?'));
    $out = [];
    foreach (db_all("SELECT task_id, channel, MAX(created_at) AS created_at FROM task_reminders WHERE task_id IN ($in) GROUP BY task_id, channel ORDER BY created_at", $taskIds) as $r) {
        $out[$r['task_id']] = ['created_at' => utc_to_iso($r['created_at']), 'channel' => $r['channel']];
    }
    return $out;
}
