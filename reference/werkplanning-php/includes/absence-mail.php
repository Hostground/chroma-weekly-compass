<?php
declare(strict_types=1);

/*
 * 1.10.17: e-mails over afwezigheid voor planners.
 *  - Wachtrij: nieuwe/gewijzigde afwezigheid wacht 15 minuten; alles van dezelfde indiener
 *    in dat kwartier gaat samen in één e-mail.
 *  - Maandag vanaf 08:00: overzicht van alle goedgekeurde afwezigheden voor de komende 30 dagen.
 */

const ABSENCE_QUEUE_MINUTES = 15;
const ABSENCE_PART_LABEL = ['full' => 'Hele dag', 'morning' => 'Voormiddag', 'afternoon' => 'Namiddag', 'custom' => 'Specifieke uren'];
const ABSENCE_STATUS_LABEL = ['pending' => 'Ter goedkeuring', 'approved' => 'Goedgekeurd', 'rejected' => 'Afgewezen'];

function ensure_absence_mail_tables(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    try {
        db_run("CREATE TABLE IF NOT EXISTS absence_queue (
  id CHAR(36) NOT NULL PRIMARY KEY,
  absence_id CHAR(36) NOT NULL,
  submitted_by CHAR(36) NOT NULL,
  action VARCHAR(20) NOT NULL DEFAULT 'create',
  send_after DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY absence_queue_unique (absence_id),
  KEY absence_queue_due_idx (send_after)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        db_run("CREATE TABLE IF NOT EXISTS absence_weekly_mail_log (
  planner_id CHAR(36) NOT NULL,
  week_key CHAR(8) NOT NULL,
  sent_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (planner_id, week_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } catch (Throwable) {
    }
    try {
        db_run(
            'INSERT IGNORE INTO email_templates (`key`, category, display_name, subject, body) VALUES (?,?,?,?,?)',
            ['absence_digest', 'absence', 'Nieuwe afwezigheid (gebundeld)', '{{indiener}} gaf {{aantal}} afwezigheid(en) in',
             "Hallo {{naam}},\n\n{{indiener}} heeft afwezigheid ingegeven of aangepast:\n\n{{afwezigheden}}\nBekijk het afwezigheidsoverzicht: {{link}}"]
        );
        // 1.10.27: geen goedkeuring meer; standaardtekst bijwerken als die niet zelf werd aangepast.
        db_run("UPDATE email_templates SET body = REPLACE(body, 'Bekijk of beoordeel de aanvraag:', 'Bekijk het afwezigheidsoverzicht:') WHERE `key` = 'absence_digest'");
        db_run(
            'INSERT IGNORE INTO email_templates (`key`, category, display_name, subject, body) VALUES (?,?,?,?,?)',
            ['absence_weekly', 'absence', 'Afwezigheden komende 30 dagen (maandag 8u)', 'Afwezigheden {{periode}} ({{aantal}})',
             "Hallo {{naam}},\n\nDeze collega's zijn de komende 30 dagen ({{periode}}) afwezig:\n\n{{overzicht}}\nBekijk het overzicht: {{link}}"]
        );
    } catch (Throwable) {
    }
}

/* ---------- Pure logica (getest in tests/absence-mail.test.php) ---------- */

/** Wie krijgt de gebundelde mail: planners met de melding aan, behalve de indiener zelf. */
function absence_mail_recipients(array $plannerIds, string $submitterId, callable $wants): array
{
    $out = [];
    foreach (array_unique($plannerIds) as $pid) {
        if ($pid === $submitterId || !$wants($pid)) continue;
        $out[] = $pid;
    }
    return $out;
}

/** Verzendmoment: nieuwste invoer + 15 min. Volgt de indiener nog iets in, dan schuift de bundel mee. */
function absence_queue_send_after(DateTimeImmutable $nowUtc): string
{
    return $nowUtc->modify('+' . ABSENCE_QUEUE_MINUTES . ' minutes')->format('Y-m-d H:i:s');
}

/** Moet het maandagoverzicht nu vertrekken? (maandag, vanaf 08:00 lokale tijd) */
function absence_weekly_is_due(DateTimeImmutable $nowLocal): bool
{
    return (int) $nowLocal->format('N') === 1 && (int) $nowLocal->format('G') >= 8;
}

function absence_week_key(DateTimeImmutable $nowLocal): string
{
    return $nowLocal->format('o') . 'W' . $nowLocal->format('W');
}

/**
 * 1.10.35: compacte, leesbare datum ("do 24-12", jaartal alleen bij een ander jaar dan $year).
 */
function absence_mail_date(string $d, int $year): string
{
    $days = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'];
    $t = new DateTimeImmutable($d);
    return $days[(int) $t->format('N') - 1] . ' ' . $t->format('d-m') . ((int) $t->format('Y') !== $year ? '-' . $t->format('Y') : '');
}

/**
 * 1.10.35: één afwezigheid als rij (naam + duur, dan periode · dagdeel, dan reden).
 * Opbouw in tekst: "▸ Naam · N dagen" met ingesprongen vervolgregels (3 spaties), die delivery_html_body als kaartrij toont.
 * $a: from, to, part, start_time, end_time, reason, user_name.
 */
function absence_mail_line(array $a, bool $withName = true, ?int $year = null): string
{
    $year ??= (int) date('Y');
    $days = (int) round(((new DateTimeImmutable($a['to']))->getTimestamp() - (new DateTimeImmutable($a['from']))->getTimestamp()) / 86400) + 1;
    $dates = $a['from'] === $a['to'] ? absence_mail_date($a['from'], $year) : absence_mail_date($a['from'], $year) . ' t/m ' . absence_mail_date($a['to'], $year);
    $part = ABSENCE_PART_LABEL[$a['part']] ?? 'Hele dag';
    if ($a['part'] === 'custom') $part = $a['start_time'] . ' – ' . $a['end_time'];
    $head = $withName ? (string) $a['user_name'] : $dates;
    $out = '▸ ' . $head . ' · ' . $days . ($days === 1 ? ' dag' : ' dagen') . "\n";
    $out .= '   ' . ($withName ? $dates . ' · ' : '') . $part . "\n";
    if (trim((string) ($a['reason'] ?? '')) !== '') $out .= '   ' . trim((string) $a['reason']) . "\n";
    return $out;
}

/**
 * 1.10.27: opvallend kader met geplande taken die herpland moeten worden.
 * $clashes: [title, starts_at, ends_at] in lokale tijd 'Y-m-d H:i'; optioneel user_name.
 */
function absence_clash_block(array $clashes): string
{
    if (!$clashes) return '';
    $days = ['Ma', 'Di', 'Wo', 'Do', 'Vr', 'Za', 'Zo'];
    $months = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
    $n = count($clashes);
    $out = "⚠️ LET OP: de volgende geplande " . ($n === 1 ? 'taak moet' : 'taken moeten') . " herpland worden:\n";
    foreach ($clashes as $c) {
        $s = new DateTimeImmutable((string) $c['starts_at']);
        $e = new DateTimeImmutable((string) ($c['ends_at'] ?? $c['starts_at']));
        $out .= '  • ' . $days[(int) $s->format('N') - 1] . ' ' . (int) $s->format('j') . ' ' . $months[(int) $s->format('n') - 1] . ': '
            . (!empty($c['user_name']) ? $c['user_name'] . ' – ' : '') . $c['title'] . ' (' . $s->format('H:i') . ' - ' . $e->format('H:i') . ")\n";
    }
    return $out . "\n";
}

/** 1.10.27: onderwerp krijgt een waarschuwing zodra er overlappende taken zijn. */
function absence_digest_subject(string $subject, int $clashCount): string
{
    if ($clashCount <= 0) return $subject;
    return '⚠️ [GEPLANDE TAAK] ' . $subject . ' (' . $clashCount . ' overlappende ' . ($clashCount === 1 ? 'taak' : 'taken') . ')';
}

/** Groepeert afwezigheden per ISO-week (chronologisch). */
function absence_weekly_text(array $items, ?int $year = null): string
{
    $year ??= (int) date('Y');
    usort($items, static fn($x, $y) => [$x['from'], $x['user_name']] <=> [$y['from'], $y['user_name']]);
    $out = '';
    $current = null;
    foreach ($items as $a) {
        $d = new DateTimeImmutable($a['from']);
        $key = $d->format('oW');
        if ($key !== $current) {
            $mon = $d->modify('monday this week');
            if ($current !== null) $out .= "\n";
            $out .= '• Week ' . (int) $d->format('W') . ' (' . $mon->format('d-m') . ' – ' . $mon->modify('+6 days')->format('d-m') . ")\n";
            $current = $key;
        }
        $out .= absence_mail_line($a, true, $year);
    }
    if ($out === '') return "Er zijn de komende 30 dagen geen afwezigheden.\n";
    $n = count($items);
    $people = count(array_unique(array_column($items, 'user_name')));
    return $n . ' ' . ($n === 1 ? 'afwezigheid' : 'afwezigheden') . ' · ' . $people . ' ' . ($people === 1 ? 'collega' : "collega's") . "\n\n" . $out . "\n";
}

/**
 * 1.10.19: samenvatting van de wachtrij voor het statusbakje (pure functie).
 * $rows: [submitted_by, user_name, action, send_after (UTC 'Y-m-d H:i:s')].
 */
function absence_queue_summary(array $rows, DateTimeImmutable $nowUtc): array
{
    $groups = [];
    foreach ($rows as $r) {
        $k = (string) $r['submitted_by'];
        if (!isset($groups[$k])) $groups[$k] = ['submitter' => (string) ($r['user_name'] ?? 'Iemand'), 'count' => 0, 'actions' => [], 'send_after' => (string) $r['send_after']];
        $groups[$k]['count']++;
        $groups[$k]['actions'][(string) $r['action']] = true;
        if ((string) $r['send_after'] < $groups[$k]['send_after']) $groups[$k]['send_after'] = (string) $r['send_after'];
    }
    $utc = new DateTimeZone('UTC');
    $out = [];
    foreach ($groups as $g) {
        $at = new DateTimeImmutable($g['send_after'], $utc);
        $out[] = ['submitter' => $g['submitter'], 'count' => $g['count'], 'actions' => array_keys($g['actions']),
                  'send_at' => $at->format('Y-m-d\\TH:i:s\\Z'), 'seconds_left' => max(0, $at->getTimestamp() - $nowUtc->getTimestamp())];
    }
    usort($out, static fn($a, $b) => strcmp($a['send_at'], $b['send_at']));
    return ['count' => count($out), 'items' => count($rows), 'next_send_at' => $out[0]['send_at'] ?? null, 'groups' => $out];
}

function absence_queue_status(): array
{
    ensure_absence_mail_tables();
    $rows = db_all('SELECT q.submitted_by, q.action, q.send_after, u.full_name AS user_name FROM absence_queue q LEFT JOIN users u ON u.id = q.submitted_by');
    return absence_queue_summary($rows, new DateTimeImmutable('now', new DateTimeZone('UTC')));
}

/** Beheerder: alles in de wachtrij meteen versturen. */
function absence_queue_flush(): int
{
    ensure_absence_mail_tables();
    db_run('UPDATE absence_queue SET send_after = UTC_TIMESTAMP() - INTERVAL 1 SECOND');
    return absence_queue_process_due();
}

/* ---------- Wachtrij ---------- */

/** Zet een afwezigheid in de wachtrij (bij invoer of wijziging). */
function absence_queue_add(string $absenceId, string $submittedBy, string $action): void
{
    ensure_absence_mail_tables();
    try {
        $after = absence_queue_send_after(new DateTimeImmutable('now', new DateTimeZone('UTC')));
        db_run('DELETE FROM absence_queue WHERE absence_id = ?', [$absenceId]);
        db_run('INSERT INTO absence_queue (id, absence_id, submitted_by, action, send_after) VALUES (?,?,?,?,?)',
            [uuid(), $absenceId, $submittedBy, $action, $after]);
        // Hele bundel van deze indiener schuift mee, zodat alles samen vertrekt.
        db_run('UPDATE absence_queue SET send_after = ? WHERE submitted_by = ?', [$after, $submittedBy]);
    } catch (Throwable) {
    }
}

function absence_mail_planners(): array
{
    return db_all("SELECT DISTINCT u.id, u.email, u.full_name FROM users u JOIN user_roles r ON r.user_id = u.id
                   WHERE r.role IN ('admin','planner') AND u.deactivated_at IS NULL AND u.email IS NOT NULL AND u.email <> ''");
}

/** Verstuurt de bundels waarvan het kwartier voorbij is. Geeft aantal verstuurde mails terug. */
function absence_queue_process_due(): int
{
    ensure_absence_mail_tables();
    ensure_absence_table();
    $template = email_template('absence_digest');
    $rows = db_all('SELECT q.*, a.id AS aid FROM absence_queue q LEFT JOIN absences a ON a.id = q.absence_id WHERE q.send_after <= UTC_TIMESTAMP() ORDER BY q.created_at');
    if (!$rows) return 0;
    $bySubmitter = [];
    foreach ($rows as $r) $bySubmitter[$r['submitted_by']][] = $r;

    $names = [];
    foreach (db_all('SELECT id, full_name FROM users') as $u) $names[$u['id']] = (string) $u['full_name'];
    $planners = absence_mail_planners();
    $byId = array_column($planners, null, 'id');
    $sent = 0;

    foreach ($bySubmitter as $submitter => $items) {
        // Eerst uit de wachtrij halen, zodat een fout nooit dubbel mailt.
        foreach ($items as $it) db_run('DELETE FROM absence_queue WHERE id = ?', [$it['id']]);
        if (!$template || !$template['enabled']) continue;
        $text = '';
        $count = 0;
        $clashes = [];
        foreach ($items as $it) {
            if (!$it['aid']) continue; // intussen verwijderd
            $a = db_one('SELECT * FROM absences WHERE id = ?', [$it['aid']]);
            if (!$a || $a['status'] === 'rejected') continue;
            $text .= absence_mail_line(absence_row_out($a, $names));
            $count++;
            foreach (absence_task_clashes((string) $a['user_id'], (string) $a['starts_at'], (string) $a['ends_at']) as $t) {
                $clashes[$t['id']] = ['title' => (string) $t['title'], 'user_name' => $names[$a['user_id']] ?? '',
                    'starts_at' => utc_to_local($t['starts_at'])->format('Y-m-d H:i'), 'ends_at' => utc_to_local($t['ends_at'])->format('Y-m-d H:i')];
            }
        }
        if ($count === 0) continue;
        $clashText = absence_clash_block(array_values($clashes));
        $text = $clashText . $text;
        $to = absence_mail_recipients(array_keys($byId), (string) $submitter,
            static fn(string $pid): bool => user_wants_channel($pid, 'absence_submitted', 'email'));
        foreach ($to as $pid) {
            $p = $byId[$pid];
            $r = render_template($template, [
                'naam' => (string) $p['full_name'],
                'indiener' => $names[$submitter] ?? 'Iemand',
                'aantal' => (string) $count,
                'afwezigheden' => $text,
                'link' => base_url('/?page=afwezigheid'),
            ]);
            $body = $r['body'];
            if (!str_contains((string) $template['body'], '{{afwezigheden}}')) $body = rtrim($body) . "\n\n" . $text;
            $err = null;
            try {
                if (send_mail((string) $p['email'], (string) $p['full_name'], absence_digest_subject($r['subject'], count($clashes)), $body, $err, ['recipient_id' => $pid])) $sent++;
            } catch (Throwable) {
            }
        }
    }
    return $sent;
}

/* ---------- Maandagoverzicht ---------- */

function absence_weekly_process_due(bool $force = false): int
{
    ensure_absence_mail_tables();
    ensure_absence_table();
    $tz = app_timezone();
    $now = new DateTimeImmutable('now', $tz);
    if (!$force && !absence_weekly_is_due($now)) return 0;
    $template = email_template('absence_weekly');
    if (!$template || !$template['enabled']) return 0;
    $weekKey = absence_week_key($now);

    $todo = [];
    foreach (absence_mail_planners() as $p) {
        if (db_one('SELECT planner_id FROM absence_weekly_mail_log WHERE planner_id = ? AND week_key = ?', [$p['id'], $weekKey])) continue;
        if (!user_wants_channel((string) $p['id'], 'absence_weekly', 'email')) continue;
        $todo[] = $p;
    }
    if (!$todo) return 0;

    $start = $now->setTime(0, 0);
    $end = $start->modify('+31 days');
    $utc = new DateTimeZone('UTC');
    $names = [];
    foreach (db_all('SELECT id, full_name FROM users') as $u) $names[$u['id']] = (string) $u['full_name'];
    $rows = db_all("SELECT * FROM absences WHERE status = 'approved' AND starts_at < ? AND ends_at > ? ORDER BY starts_at",
        [$end->setTimezone($utc)->format('Y-m-d H:i:s'), $start->setTimezone($utc)->format('Y-m-d H:i:s')]);
    $items = array_map(static fn($a) => absence_row_out($a, $names), $rows);
    $text = absence_weekly_text($items);
    $periode = $start->format('d-m') . ' – ' . $end->modify('-1 day')->format('d-m');

    $sent = 0;
    foreach ($todo as $p) {
        try {
            db_run('INSERT IGNORE INTO absence_weekly_mail_log (planner_id, week_key) VALUES (?,?)', [$p['id'], $weekKey]);
            $r = render_template($template, [
                'naam' => (string) $p['full_name'],
                'periode' => $periode,
                'aantal' => (string) count($items),
                'overzicht' => $text,
                'link' => base_url('/?page=afwezigheid&view=calendar'),
            ]);
            $body = $r['body'];
            if (!str_contains((string) $template['body'], '{{overzicht}}')) $body = rtrim($body) . "\n\n" . $text;
            $err = null;
            if (send_mail((string) $p['email'], (string) $p['full_name'], $r['subject'], $body, $err, ['recipient_id' => (string) $p['id']])) $sent++;
        } catch (Throwable) {
        }
    }
    return $sent;
}


/* ---------- Testmail voor de beheerder (1.10.18) ---------- */

/** Stuurt een voorbeeld van de gebundelde mail ('digest') of het 30-dagenoverzicht ('weekly') naar één gebruiker. */
function absence_mail_test(string $userId, string $kind): bool
{
    ensure_absence_mail_tables();
    ensure_absence_table();
    $me = db_one('SELECT id, email, full_name FROM users WHERE id = ?', [$userId]);
    if (!$me || trim((string) $me['email']) === '') throw new RuntimeException('Je account heeft geen e-mailadres.');
    $template = email_template($kind === 'weekly' ? 'absence_weekly' : 'absence_digest');
    if (!$template) throw new RuntimeException('E-mailsjabloon niet gevonden.');
    $names = [];
    foreach (db_all('SELECT id, full_name FROM users') as $u) $names[$u['id']] = (string) $u['full_name'];
    $tz = app_timezone();
    $utc = new DateTimeZone('UTC');
    $start = (new DateTimeImmutable('now', $tz))->setTime(0, 0);
    $end = $start->modify('+31 days');
    $rows = db_all("SELECT * FROM absences WHERE status <> 'rejected' AND starts_at < ? AND ends_at > ? ORDER BY starts_at",
        [$end->setTimezone($utc)->format('Y-m-d H:i:s'), $start->setTimezone($utc)->format('Y-m-d H:i:s')]);
    $items = array_map(static fn($a) => absence_row_out($a, $names), $rows);
    if ($kind === 'weekly') {
        $items = array_values(array_filter($items, static fn($a) => ($a['status'] ?? '') === 'approved'));
        $text = absence_weekly_text($items);
        $vars = ['naam' => (string) $me['full_name'], 'periode' => $start->format('d-m') . ' – ' . $end->modify('-1 day')->format('d-m-Y'),
            'aantal' => (string) count($items), 'overzicht' => $text, 'link' => base_url('/?page=afwezigheid&view=calendar')];
        $ph = '{{overzicht}}';
    } else {
        $items = array_slice($items, 0, 3);
        $text = '';
        foreach ($items as $a) $text .= absence_mail_line($a);
        if ($text === '') $text = "- Voorbeeld: Jan, 20-11 tot 21-11 (Vakantie)\n";
        $vars = ['naam' => (string) $me['full_name'], 'indiener' => 'Voorbeeld medewerker', 'aantal' => (string) max(1, count($items)),
            'afwezigheden' => $text, 'link' => base_url('/?page=afwezigheid')];
        $ph = '{{afwezigheden}}';
    }
    $r = render_template($template, $vars);
    $body = $r['body'];
    if (!str_contains((string) $template['body'], $ph)) $body = rtrim($body) . "\n\n" . $text;
    $err = null;
    $ok = send_mail((string) $me['email'], (string) $me['full_name'], '[TEST] ' . $r['subject'], $body, $err, ['recipient_id' => $userId]);
    if (!$ok) throw new RuntimeException('Versturen mislukt' . ($err ? ': ' . $err : '.'));
    return true;
}
