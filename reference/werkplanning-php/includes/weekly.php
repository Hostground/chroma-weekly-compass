<?php
declare(strict_types=1);

/*
 * Wekelijkse planning per e-mail: elke maandag vanaf 12:00 (lokale tijd) krijgt elke
 * medewerker één compact overzicht van zijn taken voor de huidige week.
 */

function ensure_weekly_tables(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    db()->exec("CREATE TABLE IF NOT EXISTS weekly_mail_log (
  user_id CHAR(36) NOT NULL,
  week_key CHAR(8) NOT NULL,
  sent_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, week_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    try {
        db_run(
            "INSERT IGNORE INTO email_templates (`key`, category, display_name, subject, body) VALUES (?,?,?,?,?)",
            ['weekly_planning', 'task', 'Weekplanning (maandag 12u)', 'Je planning voor week {{week_nummer}} ({{aantal_taken}} taken)',
             "Hallo {{naam}},\n\nDit staat er deze week ({{week_label}}) op je planning:\n\n{{weekplanning}}\nBekijk je planning: {{link}}"]
        );
    } catch (Throwable) {
    }
}

const WEEKLY_DAYS = ['maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag', 'zondag'];
const WEEKLY_MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

function weekly_short_date(DateTimeImmutable $d): string
{
    return (int) $d->format('j') . ' ' . WEEKLY_MONTHS[(int) $d->format('n') - 1];
}

/** Bouwt de compacte weektekst voor één medewerker. Geeft [tekst, aantal] terug. */
function weekly_build_list(string $userId, DateTimeImmutable $monday, array $recurringIds): array
{
    $utc = new DateTimeZone('UTC');
    $tz = app_timezone();
    $from = $monday->setTimezone($utc)->format('Y-m-d H:i:s');
    $to = $monday->modify('+7 days')->setTimezone($utc)->format('Y-m-d H:i:s');

    $tasks = db_all(
        "SELECT id, title, starts_at, ends_at, all_day, status, address FROM tasks
         WHERE assignee_id = ? AND starts_at < ? AND ends_at >= ? AND status <> 'done'
         ORDER BY starts_at ASC",
        [$userId, $to, $from]
    );
    $todos = db_all(
        'SELECT title FROM todo_items WHERE is_done = 0 AND (assigned_to = ? OR assigned_to IS NULL OR FIND_IN_SET(?, assignee_ids))
         ORDER BY position ASC, created_at ASC LIMIT 30',
        [$userId, $userId]
    );

    $days = array_fill(0, 7, ['plan' => [], 'rec' => []]);
    foreach ($tasks as $t) {
        $start = (new DateTimeImmutable((string) $t['starts_at'], $utc))->setTimezone($tz);
        $idx = (int) floor(($start->getTimestamp() - $monday->getTimestamp()) / 86400);
        $idx = max(0, min(6, $idx));
        if (isset($recurringIds[$t['id']])) {
            $days[$idx]['rec'][] = (string) $t['title'];
        } else {
            $line = '  ' . (task_is_all_day($t) ? 'hele dag' : $start->format('H:i')) . '  ' . $t['title'];
            if (!empty($t['address'])) $line .= ' · ' . $t['address'];
            $days[$idx]['plan'][] = $line;
        }
    }

    $out = '';
    foreach ($days as $i => $d) {
        if (!$d['plan'] && !$d['rec']) continue;
        $date = $monday->modify("+$i days");
        $out .= '• ' . ucfirst(WEEKLY_DAYS[$i]) . ' ' . weekly_short_date($date) . "\n";
        foreach ($d['plan'] as $l) $out .= $l . "\n";
        if ($d['rec']) $out .= '  ↻ ' . implode(', ', $d['rec']) . "\n";
        $out .= "\n";
    }
    if ($todos) {
        $out .= '• ☑ Losse taken (' . count($todos) . ")\n";
        foreach ($todos as $t) $out .= '  ☐ ' . trim((string) $t['title']) . "\n";
        $out .= "\n";
    }
    if ($out === '') {
        $out = "Er staan deze week geen taken voor je gepland.\n\n";
    }
    return [$out, count($tasks) + count($todos)];
}

/** Verstuurt het weekoverzicht als het maandag na 12:00 is (één keer per week per medewerker). */
function weekly_process_due(bool $force = false): int
{
    ensure_weekly_tables();
    $tz = app_timezone();
    $now = new DateTimeImmutable('now', $tz);
    if (!$force && ((int) $now->format('N') !== 1 || (int) $now->format('G') < 12)) {
        return 0;
    }
    $template = email_template('weekly_planning');
    if (!$template || !$template['enabled']) return 0;

    $monday = $now->modify('monday this week')->setTime(0, 0);
    $weekKey = $monday->format('o') . 'W' . $monday->format('W');
    $settings = app_settings();

    $recurringIds = [];
    try {
        ensure_recurring_tables();
        foreach (db_all('SELECT task_id FROM recurring_task_occurrences WHERE task_id IS NOT NULL') as $o) {
            $recurringIds[$o['task_id']] = true;
        }
    } catch (Throwable) {
    }

    $users = db_all(
        'SELECT u.id, u.email, u.full_name FROM users u
         LEFT JOIN weekly_mail_log w ON w.user_id = u.id AND w.week_key = ?
         WHERE u.deactivated_at IS NULL AND w.user_id IS NULL',
        [$weekKey]
    );
    $sent = 0;
    foreach ($users as $u) {
        if (empty($u['email']) || !user_wants_channel((string) $u['id'], 'weekly', 'email')) continue;
        try {
            [$list, $count] = weekly_build_list((string) $u['id'], $monday, $recurringIds);
            // Markeer eerst als verstuurd zodat een mislukte poging nooit dubbel mailt.
            db_run('INSERT IGNORE INTO weekly_mail_log (user_id, week_key) VALUES (?,?)', [$u['id'], $weekKey]);
            if ($count === 0) continue;
            $rendered = render_template($template, [
                'naam' => (string) $u['full_name'],
                'week_nummer' => (string) (int) $monday->format('W'),
                'week_label' => weekly_short_date($monday) . ' – ' . weekly_short_date($monday->modify('+6 days')),
                'weekplanning' => $list,
                'aantal_taken' => (string) $count,
                'bedrijf' => (string) ($settings['company_name'] ?? ''),
                'link' => base_url('/?page=planning'),
            ]);
            $body = $rendered['body'];
            if (!str_contains((string) $template['body'], '{{weekplanning}}')) {
                $body = rtrim($body) . "\n\n" . $list;
            }
            $err = null;
            if (send_mail((string) $u['email'], (string) $u['full_name'], $rendered['subject'], $body, $err, ['recipient_id' => (string) $u['id']])) {
                $sent++;
            }
        } catch (Throwable) {
        }
    }
    return $sent;
}
