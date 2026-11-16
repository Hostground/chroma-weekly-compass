<?php
declare(strict_types=1);

/*
 * Maandoverzicht automatische taken (sinds 1.6.47).
 * Elke 1e van de maand krijgt elke planner/beheerder een overzicht van alle actieve
 * terugkerende taken via e-mail, push en Telegram. Tot hij het overzicht als "gezien"
 * markeert, volgt elke 24 uur een herinnering.
 */

const MONTHLY_REMIND_HOURS = 24;
const MONTHLY_MONTHS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];

function ensure_monthly_tables(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    db()->exec("CREATE TABLE IF NOT EXISTS monthly_review (
  user_id CHAR(36) NOT NULL,
  month_key CHAR(7) NOT NULL,
  is_test TINYINT(1) NOT NULL DEFAULT 0,
  sent_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_sent_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reminders INT NOT NULL DEFAULT 0,
  seen_at DATETIME NULL,
  PRIMARY KEY (user_id, month_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    try {
        db_run(
            "INSERT IGNORE INTO email_templates (`key`, category, display_name, subject, body) VALUES (?,?,?,?,?)",
            ['monthly_recurring', 'task', 'Maandoverzicht automatische taken (planners)', '{{herinnering}}Automatische taken voor {{maand}} ({{aantal}})',
             "Hallo {{naam}},\n\nHet overzicht van de automatische taken voor {{maand}} staat klaar ({{aantal}} taken).\n\nBekijk het en markeer het als gezien: {{link}}\n\nZolang je het niet als gezien markeert, krijg je elke 24 uur een herinnering."]
        );
        db_run("UPDATE email_templates SET body = ? WHERE `key` = 'monthly_recurring' AND body LIKE '%{{overzicht}}%'", ["Hallo {{naam}},\n\nHet overzicht van de automatische taken voor {{maand}} staat klaar ({{aantal}} taken).\n\nBekijk het en markeer het als gezien: {{link}}\n\nZolang je het niet als gezien markeert, krijg je elke 24 uur een herinnering."]);
    } catch (Throwable) {
    }
}

function monthly_label(string $monthKey): string
{
    [$y, $m] = array_map('intval', explode('-', $monthKey));
    return MONTHLY_MONTHS[max(1, min(12, $m)) - 1] . ' ' . $y;
}

/** Alle actieve automatische taken met hun data in de opgegeven maand. */
function monthly_items(string $monthKey): array
{
    ensure_recurring_tables();
    $tz = app_timezone();
    $first = new DateTimeImmutable($monthKey . '-01', $tz);
    $days = (int) $first->format('t');
    $names = [];
    foreach (db_all('SELECT id, full_name FROM users') as $u) $names[$u['id']] = (string) $u['full_name'];
    $out = [];
    foreach (db_all("SELECT * FROM recurring_tasks WHERE status = 'active' AND in_monthly = 1 ORDER BY title") as $r) {
        $dates = [];
        for ($i = 0; $i < $days; $i++) {
            $d = $first->modify("+$i days");
            if (recurring_matches($r, $d)) $dates[] = (int) $d->format('j');
        }
        if (!$dates) continue;
        $out[] = [
            'id' => $r['id'],
            'title' => (string) $r['title'],
            'assignee' => $r['assignee_id'] ? ($names[$r['assignee_id']] ?? '') : '',
            'time' => (string) $r['start_time'],
            'todo' => ($r['task_type'] ?? 'standard') === 'todo',
            'all_day' => (int) ($r['all_day'] ?? 1) === 1,
            'dates' => $dates,
        ];
    }
    usort($out, fn($a, $b) => $a['dates'][0] <=> $b['dates'][0] ?: strcmp($a['title'], $b['title']));
    return $out;
}

const MONTHLY_WD = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'];
const MONTHLY_WD_LONG = ['maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag', 'zondag'];

/** Geeft per dag ['day' => 7, 'wd' => 'wo'] terug plus een samenvatting zoals "Elke woensdag". */
function monthly_day_info(string $monthKey, array $dates): array
{
    $first = new DateTimeImmutable($monthKey . '-01', app_timezone());
    $list = [];
    $wds = [];
    foreach ($dates as $d) {
        $n = (int) $first->setDate((int) $first->format('Y'), (int) $first->format('n'), (int) $d)->format('N') - 1;
        $list[] = ['day' => (int) $d, 'wd' => MONTHLY_WD[$n]];
        $wds[$n] = true;
    }
    $summary = '';
    if (count($dates) > 1 && count($wds) === 1) $summary = 'Elke ' . MONTHLY_WD_LONG[array_key_first($wds)];
    elseif (count($dates) >= 20) $summary = 'Bijna dagelijks';
    return ['days' => $list, 'summary' => $summary];
}

function monthly_text(array $items, string $monthKey): string
{
    if (!$items) return "Er zijn geen actieve automatische taken.\n\n";
    $short = substr(MONTHLY_MONTHS[(int) substr($monthKey, 5, 2) - 1], 0, 3);
    $out = '';
    foreach ($items as $it) {
        $out .= '• ' . $it['title'];
        if ($it['assignee'] !== '') $out .= ' — ' . $it['assignee'];
        $info = monthly_day_info($monthKey, $it['dates']);
        $days = implode(', ', array_map(fn($x) => $x['wd'] . ' ' . $x['day'], $info['days']));
        $out .= "\n  " . ($it['dates'] ? ($info['summary'] !== '' ? $info['summary'] . ': ' : '') . $days . ' ' . $short . (($it['todo'] || !empty($it['all_day'])) ? '' : ' om ' . substr($it['time'], 0, 5)) : 'Deze maand niet gepland') . "\n";
    }
    return $out . "\n";
}

/** Stuurt het overzicht naar één planner via alle kanalen. */
function monthly_send_to(array $u, string $monthKey, bool $reminder, array $items): array
{
    $label = monthly_label($monthKey);
    $count = count($items);
    $link = base_url('/?page=maandoverzicht&m=' . $monthKey);
    $res = ['email' => false, 'push' => false, 'telegram' => false];
    $prefix = $reminder ? 'Herinnering: ' : '';

    $template = email_template('monthly_recurring');
    if ($template && $template['enabled'] && !empty($u['email']) && user_wants_channel((string) $u['id'], 'monthly', 'email')) {
        $r = render_template($template, [
            'naam' => (string) $u['full_name'], 'maand' => $label, 'aantal' => (string) $count,
            'overzicht' => '', 'link' => $link, 'herinnering' => $prefix,
            'bedrijf' => (string) (app_settings()['company_name'] ?? ''),
        ]);
        $body = $r['body'];
        $err = null;
        try { $res['email'] = send_mail((string) $u['email'], (string) $u['full_name'], $r['subject'], $body, $err, ['recipient_id' => (string) $u['id']]); } catch (Throwable) {}
    }
    $err = null;
    try {
        $res['push'] = send_push((string) $u['id'], '🗓️ ' . $prefix . 'Automatische taken ' . $label, $count . ' automatische taken gepland. Tik om te bekijken en te bevestigen.', ['link' => $link], $err) > 0;
    } catch (Throwable) {}
    try {
        $chat = telegram_user_chat((string) $u['id']);
        if ($chat !== '') {
            $msg = '🗓️ <b>' . tg_escape($prefix) . 'Automatische taken ' . tg_escape($label) . "</b>\n";
            $msg .= "\n" . $count . " automatische taken gepland deze maand.\n\nBekijk en markeer als gezien: " . tg_escape($link);
            $err = null;
            $res['telegram'] = telegram_send($chat, $msg, $err);
        }
    } catch (Throwable) {}
    try { notif_add((string) $u['id'], 'monthly', $prefix . 'Automatische taken ' . $label, $count . ' automatische taken. Markeer het overzicht als gezien.', ''); } catch (Throwable) {}
    return $res;
}

function monthly_planners(?string $onlyId = null): array
{
    $sql = "SELECT DISTINCT u.id, u.email, u.full_name FROM users u JOIN user_roles r ON r.user_id = u.id
            WHERE r.role IN ('admin','planner') AND u.deactivated_at IS NULL" . ($onlyId ? ' AND u.id = ?' : '');
    return db_all($sql, $onlyId ? [$onlyId] : []);
}

/** Cron: nieuw maandoverzicht vanaf de 1e (na 8u) + herinneringen volgens het ingestelde interval. */
function monthly_process_due(): array
{
    ensure_monthly_tables();
    $now = new DateTimeImmutable('now', app_timezone());
    $monthKey = $now->format('Y-m');
    $stats = ['sent' => 0, 'reminded' => 0];
    $items = null;
    if ((int) $now->format('G') >= 8) {
        foreach (monthly_planners() as $u) {
            if (db_one('SELECT user_id FROM monthly_review WHERE user_id = ? AND month_key = ?', [$u['id'], $monthKey])) continue;
            db_run('INSERT IGNORE INTO monthly_review (user_id, month_key) VALUES (?,?)', [$u['id'], $monthKey]);
            $items ??= monthly_items($monthKey);
            monthly_send_to($u, $monthKey, false, $items);
            $stats['sent']++;
        }
    }
    $hours = (int) (app_settings()['monthly_remind_hours'] ?? MONTHLY_REMIND_HOURS);
    if ($hours <= 0) return $stats;
    $due = db_all('SELECT m.user_id, m.month_key FROM monthly_review m JOIN users u ON u.id = m.user_id
        WHERE m.seen_at IS NULL AND u.deactivated_at IS NULL AND m.last_sent_at <= (NOW() - INTERVAL ' . $hours . ' HOUR)');
    foreach ($due as $d) {
        $u = monthly_planners((string) $d['user_id'])[0] ?? null;
        if (!$u) continue;
        db_run('UPDATE monthly_review SET last_sent_at = NOW(), reminders = reminders + 1 WHERE user_id = ? AND month_key = ?', [$d['user_id'], $d['month_key']]);
        monthly_send_to($u, (string) $d['month_key'], true, monthly_items((string) $d['month_key']));
        $stats['reminded']++;
    }
    return $stats;
}

/** Beheerder-test: verstuurt het overzicht nu naar zichzelf (en zet een openstaande controle klaar). */
function monthly_test(string $userId, bool $reminder): array
{
    ensure_monthly_tables();
    $monthKey = (new DateTimeImmutable('now', app_timezone()))->format('Y-m');
    $u = monthly_planners($userId)[0] ?? null;
    if (!$u) throw new RuntimeException('Alleen planners of beheerders kunnen dit testen.');
    db_run('INSERT INTO monthly_review (user_id, month_key, is_test) VALUES (?,?,1)
            ON DUPLICATE KEY UPDATE seen_at = NULL, last_sent_at = NOW()', [$userId, $monthKey]);
    if ($reminder) db_run('UPDATE monthly_review SET reminders = reminders + 1 WHERE user_id = ? AND month_key = ?', [$userId, $monthKey]);
    return monthly_send_to($u, $monthKey, $reminder, monthly_items($monthKey));
}

/** Openstaande (niet geziene) controle voor deze gebruiker, of null. */
function monthly_pending(string $userId): ?array
{
    try {
        ensure_monthly_tables();
        return db_one('SELECT month_key, reminders FROM monthly_review WHERE user_id = ? AND seen_at IS NULL ORDER BY month_key DESC LIMIT 1', [$userId]);
    } catch (Throwable) {
        return null;
    }
}
