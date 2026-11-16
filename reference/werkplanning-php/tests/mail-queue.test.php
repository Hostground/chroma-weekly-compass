<?php
declare(strict_types=1);
require __DIR__ . '/../includes/mail-queue.php';
function ok($c, $m) { if (!$c) { fwrite(STDERR, "FAIL: $m\n"); exit(1); } echo "ok - $m\n"; }
$now = new DateTimeImmutable('2026-11-16 10:00:00', new DateTimeZone('UTC'));
$rows = [
  ['kind' => 'absence', 'group' => 'u1', 'name' => 'Jan', 'send_after' => '2026-11-16 10:10:00', 'title' => ''],
  ['kind' => 'task', 'group' => 'u2', 'name' => 'Piet', 'send_after' => '2026-11-16 10:40:00', 'title' => 'Keuring'],
  ['kind' => 'task', 'group' => 'u2', 'name' => 'Piet', 'send_after' => '2026-11-16 10:40:00', 'title' => 'Onderhoud'],
  ['kind' => 'confirm', 'group' => 'u3', 'name' => 'An', 'send_after' => '2026-11-16 09:59:00', 'title' => 'Hal B'],
];
$s = mail_queue_summary($rows, $now);
ok($s['count'] === 3 && $s['items'] === 4, 'three queues give three messages from four items');
ok($s['groups'][0]['kind'] === 'confirm' && $s['groups'][0]['seconds_left'] === 0, 'overdue first, clamped to 0');
ok($s['groups'][0]['subject'] === 'Taak bevestigd: Hal B', 'single confirmation subject names task');
ok($s['groups'][2]['subject'] === 'Nieuwe taken op je planning (2)', 'two tasks use bundled subject');
ok($s['groups'][1]['subject'] === 'Jan gaf 1 afwezigheid(en) in', 'absence subject names submitter');
$t = mail_queue_summary([$rows[1]], $now, ['task' => ['one' => 'Opdracht: {{taak}}']]);
ok($t['groups'][0]['subject'] === 'Opdracht: Keuring', 'custom template subject is used');
ok(mail_queue_summary([], $now)['count'] === 0, 'empty queue hides badge');
