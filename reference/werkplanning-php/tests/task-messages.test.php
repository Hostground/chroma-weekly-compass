<?php
declare(strict_types=1);

require_once __DIR__ . '/../includes/task-messages.php';

$fail = 0;
$assert = static function (bool $ok, string $msg) use (&$fail): void {
    if ($ok) {
        echo "PASS: $msg\n";
    } else {
        echo "FAIL: $msg\n";
        $fail++;
    }
};

// 1. Ontvangers: medewerkers + creator + actieve chatdeelnemers, zonder afzender en zonder ongerelateerde planners
$r1 = task_message_recipients(['created_by' => 'p1'], ['u1', 'u2'], 'u1', ['p1', 'p3']);
sort($r1);
$assert($r1 === ['p1', 'p3', 'u2'], 'medewerker stuurt bericht -> maker + actieve chatter + andere medewerker, niet zichzelf');

$r2 = task_message_recipients(['created_by' => 'p1'], ['u1'], 'p1', []);
$assert($r2 === ['u1'], 'planner stuurt bericht zonder andere chatters -> alleen medewerker');

$r3 = task_message_recipients(['created_by' => null], ['u1'], 'u1', []);
$assert($r3 === [], 'enige betrokkene stuurt bericht -> geen ontvangers');

// 2. Verwijderen: alleen eigen bericht binnen 5 minuten
$base = strtotime('2026-12-01 08:00:00 UTC');
$msg = ['user_id' => 'u1', 'created_at' => '2026-12-01 08:00:00', 'deleted_at' => null];
$assert(task_message_can_delete($msg, 'u1', $base + 120) === true, 'eigen bericht na 2 min mag weg');
$assert(task_message_can_delete($msg, 'u1', $base + 300) === true, 'eigen bericht op precies 5 min mag weg');
$assert(task_message_can_delete($msg, 'u1', $base + 301) === false, 'eigen bericht na 5 min en 1 sec niet meer');
$assert(task_message_can_delete($msg, 'u2', $base + 30) === false, 'bericht van iemand anders mag niet weg');
$assert(task_message_can_delete(array_merge($msg, ['deleted_at' => '2026-12-01 08:01:00']), 'u1', $base + 90) === false, 'reeds verwijderd bericht niet nogmaals');

exit($fail > 0 ? 1 : 0);