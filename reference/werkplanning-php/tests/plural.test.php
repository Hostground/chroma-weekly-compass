<?php
// Losse test: laad alleen de helper uit settings.php.
$src = file_get_contents(__DIR__ . '/../includes/settings.php');
preg_match('/function nl_plural_fix.*?\n}\n/s', $src, $m);
eval($m[0]);
require __DIR__ . '/../includes/mail-queue.php';
function eq($a, $b, $n) { if ($a !== $b) { fwrite(STDERR, "FAIL $n: '$a' !== '$b'\n"); exit(1); } echo "ok $n\n"; }
eq(nl_plural_fix('Vincent gaf 1 afwezigheid(en) in'), 'Vincent gaf 1 afwezigheid in', 'enkelvoud');
eq(nl_plural_fix('Vincent gaf 3 afwezigheid(en) in'), 'Vincent gaf 3 afwezigheden in', 'meervoud');
eq(mail_queue_subject(null, '{{naam}} gaf {{aantal}} afwezigheid(en) in', ['naam' => 'An', 'aantal' => 1]), 'An gaf 1 afwezigheid in', 'wachtrij');
