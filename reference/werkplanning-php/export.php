<?php
declare(strict_types=1);

// Export: /export.php?format=xlsx|print&from=YYYY-MM-DD&to=YYYY-MM-DD&user=&status=all|open|done&parts=tasks,todos,absences
require __DIR__ . '/includes/bootstrap.php';
start_session();
require_once __DIR__ . '/includes/export.php';

$me = require_login(false);
$o = export_options($_GET, $me, is_planner());
$data = export_collect($o);

if (($_GET['format'] ?? '') === 'xlsx') {
    if (!class_exists('ZipArchive')) {
        http_response_code(500);
        exit('Excel-export is niet beschikbaar: de PHP-extensie "zip" ontbreekt op de server.');
    }
    $path = xlsx_build($data);
    header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    header('Content-Disposition: attachment; filename="werkplanning-' . $o['from'] . '-' . $o['to'] . '.xlsx"');
    header('Content-Length: ' . filesize($path));
    header('Cache-Control: no-store');
    readfile($path);
    @unlink($path);
    exit;
}

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
echo export_print_html($o, $data);
