<?php
declare(strict_types=1);

// Run: php tests/absence-mail.test.php — pure regels van de afwezigheidsmails (1.10.17).
function db_run(string $sql, array $p = []): void {}
require __DIR__ . '/../includes/absence-mail.php';

$fail = 0;
function check(string $name, bool $ok): void { global $fail; echo ($ok ? 'ok   ' : 'FAIL ') . $name . "\n"; if (!$ok) $fail++; }

$yes = static fn(string $id): bool => $id !== 'p3';
check('planner die eigen verlof ingeeft krijgt geen mail, collega wel',
    absence_mail_recipients(['p1', 'p2', 'p3'], 'p1', $yes) === ['p2']);
check('medewerker als indiener: alle planners met melding aan',
    absence_mail_recipients(['p1', 'p2', 'p3'], 'staff', $yes) === ['p1', 'p2']);

$utc = new DateTimeZone('UTC');
check('wachtrij wacht 15 minuten',
    absence_queue_send_after(new DateTimeImmutable('2026-11-16 10:00:00', $utc)) === '2026-11-16 10:15:00');

$bxl = new DateTimeZone('Europe/Brussels');
check('maandag 07:59 nog niet', !absence_weekly_is_due(new DateTimeImmutable('2026-11-16 07:59', $bxl)));
check('maandag 08:00 wel', absence_weekly_is_due(new DateTimeImmutable('2026-11-16 08:00', $bxl)));
check('dinsdag niet', !absence_weekly_is_due(new DateTimeImmutable('2026-11-17 09:00', $bxl)));
check('weeksleutel ISO-week', absence_week_key(new DateTimeImmutable('2026-11-16 08:00', $bxl)) === '2026W47');

$line = absence_mail_line(['user_name' => 'Jan', 'from' => '2026-11-20', 'to' => '2026-11-21', 'part' => 'morning', 'start_time' => '07:00', 'end_time' => '12:00', 'reason' => 'Vakantie', 'status' => 'pending'], true, 2026);
check('rij: naam + dagen, periode met weekdag + dagdeel, reden apart', $line === "▸ Jan · 2 dagen\n   vr 20-11 t/m za 21-11 · Voormiddag\n   Vakantie\n");
$custom = absence_mail_line(['user_name' => 'An', 'from' => '2026-11-20', 'to' => '2026-11-20', 'part' => 'custom', 'start_time' => '09:00', 'end_time' => '11:00', 'reason' => null, 'status' => 'approved'], true, 2026);
check('lege reden weggelaten, 1 dag enkelvoud', $custom === "▸ An · 1 dag\n   vr 20-11 · 09:00 – 11:00\n");
$cross = absence_mail_line(['user_name' => 'D', 'from' => '2026-12-24', 'to' => '2027-01-03', 'part' => 'full', 'start_time' => '', 'end_time' => '', 'reason' => ''], true, 2026);
check('jaartal alleen bij ander jaar, 11 dagen', str_contains($cross, '· 11 dagen') && str_contains($cross, 'do 24-12 t/m zo 03-01-2027'));
check('onderwerp zonder conflict blijft gelijk', absence_digest_subject('Vincent gaf 1 afwezigheid(en) in', 0) === 'Vincent gaf 1 afwezigheid(en) in');
check('onderwerp met 1 conflict krijgt waarschuwing', absence_digest_subject('Vincent gaf afwezigheid in', 1) === '⚠️ [GEPLANDE TAAK] Vincent gaf afwezigheid in (1 overlappende taak)');
check('onderwerp met 2 conflicten meervoud', str_ends_with(absence_digest_subject('X', 2), '(2 overlappende taken)'));
$blk = absence_clash_block([['title' => 'Tuin & Maaien', 'starts_at' => '2026-11-18 08:30', 'ends_at' => '2026-11-18 12:00']]);
check('kader toont dag en taak', str_contains($blk, '⚠️ LET OP: de volgende geplande taak moet herpland worden:') && str_contains($blk, '• Wo 18 nov: Tuin & Maaien (08:30 - 12:00)'));
check('geen conflict = geen kader', absence_clash_block([]) === '');

$txt = absence_weekly_text([
    ['user_name' => 'Zoë', 'from' => '2026-11-30', 'to' => '2026-11-30', 'part' => 'full', 'start_time' => '', 'end_time' => '', 'reason' => '', 'status' => 'approved'],
    ['user_name' => 'Bart', 'from' => '2026-11-18', 'to' => '2026-11-18', 'part' => 'full', 'start_time' => '', 'end_time' => '', 'reason' => '', 'status' => 'approved'],
]);
check('overzicht telt afwezigheden en collega\'s', str_starts_with($txt, "2 afwezigheden · 2 collega's"));
check('overzicht chronologisch en per week', strpos($txt, 'Week 47') < strpos($txt, 'Bart') && strpos($txt, 'Bart') < strpos($txt, 'Week 49') && strpos($txt, 'Week 49') < strpos($txt, 'Zoë'));

$now = new DateTimeImmutable('2026-11-16 12:00:00', new DateTimeZone('UTC'));
$sum = absence_queue_summary([
    ['submitted_by' => 'a', 'user_name' => 'An', 'action' => 'create', 'send_after' => '2026-11-16 12:10:00'],
    ['submitted_by' => 'a', 'user_name' => 'An', 'action' => 'update', 'send_after' => '2026-11-16 12:10:00'],
    ['submitted_by' => 'b', 'user_name' => 'Bart', 'action' => 'create', 'send_after' => '2026-11-16 11:58:00'],
], $now);
check('wachtrij: 2 mails (per indiener), 3 afwezigheden', $sum['count'] === 2 && $sum['items'] === 3);
check('wachtrij: eerstvolgende eerst, over tijd = 0 s', $sum['groups'][0]['submitter'] === 'Bart' && $sum['groups'][0]['seconds_left'] === 0);
check('wachtrij: 10 min resterend voor An', $sum['groups'][1]['seconds_left'] === 600 && $sum['groups'][1]['count'] === 2);
check('wachtrij leeg', absence_queue_summary([], $now)['count'] === 0 && absence_queue_summary([], $now)['next_send_at'] === null);

exit($fail ? 1 : 0);
