<?php
declare(strict_types=1);

/*
 * 1.10.20: overzicht van alle wachtrijen (afwezigheden, taaktoewijzingen,
 * taakbevestigingen) voor het statusbakje van de beheerder.
 */

/** Onderwerp zoals de mail het zal krijgen; valt terug op een vaste tekst. */
function mail_queue_subject(?string $tplSubject, string $fallback, array $vars): string
{
    $s = ($tplSubject !== null && trim($tplSubject) !== '') ? $tplSubject : $fallback;
    foreach ($vars as $k => $v) $s = str_replace('{{' . $k . '}}', (string) $v, $s);
    $s = trim((string) preg_replace('/\{\{[a-z_]+\}\}/', '', $s));
    return function_exists('nl_plural_fix') ? nl_plural_fix($s) : $s;
}

/**
 * Pure samenvatting. Elke rij: kind (absence|task|confirm), group (id van ontvanger/indiener),
 * name, send_after (UTC 'Y-m-d H:i:s'), title (taaktitel of ''), action (optioneel).
 * $subjects: [kind => ['one' => onderwerp bij 1 item, 'many' => bij meerdere]] met {{naam}}, {{aantal}}, {{taak}}.
 */
function mail_queue_summary(array $rows, DateTimeImmutable $nowUtc, array $subjects = []): array
{
    $defaults = [
        'absence' => ['one' => '{{naam}} gaf {{aantal}} afwezigheid(en) in', 'many' => '{{naam}} gaf {{aantal}} afwezigheid(en) in'],
        'task' => ['one' => 'Nieuwe taak: {{taak}}', 'many' => 'Nieuwe taken op je planning ({{aantal}})'],
        'confirm' => ['one' => 'Taak bevestigd: {{taak}}', 'many' => '{{naam}} heeft {{aantal}} taken bevestigd'],
    ];
    $groups = [];
    foreach ($rows as $r) {
        $kind = (string) $r['kind'];
        $k = $kind . '|' . (string) $r['group'];
        if (!isset($groups[$k])) $groups[$k] = ['kind' => $kind, 'name' => (string) ($r['name'] ?? '') ?: 'Iemand', 'count' => 0, 'titles' => [], 'send_after' => (string) $r['send_after']];
        $groups[$k]['count']++;
        if (!empty($r['title'])) $groups[$k]['titles'][] = (string) $r['title'];
        if ((string) $r['send_after'] < $groups[$k]['send_after']) $groups[$k]['send_after'] = (string) $r['send_after'];
    }
    $utc = new DateTimeZone('UTC');
    $out = [];
    foreach ($groups as $g) {
        $at = new DateTimeImmutable($g['send_after'], $utc);
        $form = $g['count'] === 1 ? 'one' : 'many';
        $tpl = $subjects[$g['kind']][$form] ?? null;
        $subject = mail_queue_subject($tpl, $defaults[$g['kind']][$form] ?? '{{aantal}} bericht(en)',
            ['naam' => $g['name'], 'indiener' => $g['name'], 'aantal' => $g['count'], 'taak' => $g['titles'][0] ?? '']);
        $out[] = ['kind' => $g['kind'], 'submitter' => $g['name'], 'count' => $g['count'], 'subject' => $subject,
                  'send_at' => $at->format('Y-m-d\\TH:i:s\\Z'), 'seconds_left' => max(0, $at->getTimestamp() - $nowUtc->getTimestamp())];
    }
    usort($out, static fn($a, $b) => strcmp($a['send_at'], $b['send_at']));
    return ['count' => count($out), 'items' => count($rows), 'next_send_at' => $out[0]['send_at'] ?? null, 'groups' => $out];
}

function mail_queue_status(): array
{
    ensure_absence_mail_tables();
    ensure_digest_tables();
    $rows = [];
    try {
        foreach (db_all('SELECT q.submitted_by AS g, q.send_after, u.full_name AS name FROM absence_queue q LEFT JOIN users u ON u.id = q.submitted_by') as $r)
            $rows[] = ['kind' => 'absence', 'group' => $r['g'], 'name' => $r['name'], 'send_after' => $r['send_after'], 'title' => ''];
    } catch (Throwable) {}
    try {
        foreach (db_all('SELECT q.user_id AS g, q.send_after, u.full_name AS name, t.title FROM notification_queue q LEFT JOIN users u ON u.id = q.user_id LEFT JOIN tasks t ON t.id = q.task_id') as $r)
            $rows[] = ['kind' => 'task', 'group' => $r['g'], 'name' => $r['name'], 'send_after' => $r['send_after'], 'title' => $r['title']];
    } catch (Throwable) {}
    try {
        foreach (db_all('SELECT q.confirmer_id AS g, q.send_after, u.full_name AS name, t.title FROM confirmation_queue q LEFT JOIN users u ON u.id = q.confirmer_id LEFT JOIN tasks t ON t.id = q.task_id') as $r)
            $rows[] = ['kind' => 'confirm', 'group' => $r['g'], 'name' => $r['name'], 'send_after' => $r['send_after'], 'title' => $r['title']];
    } catch (Throwable) {}
    $subj = static function (string $key): ?string { try { $t = email_template($key); return $t ? (string) $t['subject'] : null; } catch (Throwable) { return null; } };
    $subjects = [
        'absence' => ['one' => $subj('absence_digest'), 'many' => $subj('absence_digest')],
        'task' => ['one' => $subj('task_assigned'), 'many' => $subj('task_digest')],
        'confirm' => ['one' => $subj('task_confirmed'), 'many' => $subj('task_confirmed_digest')],
    ];
    return mail_queue_summary($rows, new DateTimeImmutable('now', new DateTimeZone('UTC')), $subjects);
}

/** Beheerder: alle wachtrijen meteen versturen. Geeft het aantal verstuurde mails terug. */
function mail_queue_flush(): int
{
    ensure_absence_mail_tables();
    ensure_digest_tables();
    $past = 'UTC_TIMESTAMP() - INTERVAL 1 SECOND';
    foreach (['absence_queue', 'notification_queue', 'confirmation_queue'] as $t) {
        try { db_run("UPDATE $t SET send_after = $past"); } catch (Throwable) {}
    }
    $sent = 0;
    try { $sent += absence_queue_process_due(); } catch (Throwable) {}
    try { $r = digest_process_due(); $sent += (int) $r['emails'] + (int) $r['pushes']; } catch (Throwable) {}
    try { $sent += confirm_digest_process_due(); } catch (Throwable) {}
    return $sent;
}
