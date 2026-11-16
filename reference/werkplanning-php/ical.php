<?php
declare(strict_types=1);

// Publieke agendafeed: /ical.php?t=<geheime token>. Geen sessie nodig.
require __DIR__ . '/includes/bootstrap.php';
require_once __DIR__ . '/includes/calendar.php';

$user = calendar_user_by_token((string) ($_GET['t'] ?? ''));
if (!$user) {
    http_response_code(404);
    header('Content-Type: text/plain; charset=utf-8');
    exit('Agenda niet gevonden.');
}

header('Content-Type: text/calendar; charset=utf-8');
header('Content-Disposition: inline; filename="werkplanning.ics"');
header('Cache-Control: no-cache, must-revalidate');
echo calendar_build_ics($user);
