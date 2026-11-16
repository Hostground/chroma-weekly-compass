<?php
declare(strict_types=1);

require __DIR__ . '/includes/bootstrap.php';
start_session();

$user = current_user();
if (!$user) {
    http_response_code(401);
    exit('Niet aangemeld.');
}

if (isset($_GET['meter'])) {
    if (!has_permission('avant')) { http_response_code(404); exit('Foto niet gevonden.'); }
    ensure_machine_tables();
    $ref = (string) $_GET['meter'];
    $table = str_starts_with($ref, 's-') ? 'machine_sessions' : 'machine_logs';
    $photo = db_one("SELECT photo_path AS storage_path FROM {$table} WHERE id = ? AND photo_path IS NOT NULL", [substr($ref, 2)]);
    if (!$photo) { http_response_code(404); exit('Foto niet gevonden.'); }
} elseif (isset($_GET['todo'])) {
    ensure_report_tables();
    $photo = db_one('SELECT p.storage_path, t.created_by FROM todo_photos p JOIN todo_items t ON t.id = p.todo_id WHERE p.id = ?', [(string) $_GET['todo']]);
    if (!$photo || (!is_planner() && $photo['created_by'] !== user_id())) {
        http_response_code(404);
        exit('Foto niet gevonden.');
    }
} else {
    $photo = db_one('SELECT p.storage_path, t.assignee_id, t.id FROM task_photos p JOIN tasks t ON t.id = p.task_id WHERE p.id = ?', [(string) ($_GET['id'] ?? '')]);
    if (!$photo || !can_access_task(['assignee_id' => $photo['assignee_id'], 'id' => $photo['id']])) {
        http_response_code(404);
        exit('Foto niet gevonden.');
    }
}

$full = rtrim((string) config('uploads_dir', APP_ROOT . '/storage/uploads'), '/') . '/' . $photo['storage_path'];
if (!is_file($full)) {
    http_response_code(404);
    exit('Foto niet gevonden.');
}

$info = @getimagesize($full);
header('Content-Type: ' . ($info['mime'] ?? 'application/octet-stream'));
header('Content-Length: ' . filesize($full));
header('Cache-Control: private, max-age=3600');
readfile($full);
