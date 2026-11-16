<?php
declare(strict_types=1);

require __DIR__ . '/includes/bootstrap.php';
start_session();

if (!current_user() || !is_admin()) {
    http_response_code(404);
    exit('Niet gevonden.');
}
ensure_feedback_tables();
$r = db_one('SELECT screenshot_path, video_path, video_mime FROM feedback_reports WHERE id = ?', [(string) ($_GET['id'] ?? '')]);
$isVideo = ($_GET['f'] ?? '') === 'video';
$rel = $r ? ($isVideo ? $r['video_path'] : $r['screenshot_path']) : null;
$full = $rel ? uploads_root() . '/' . $rel : '';
if (!$rel || !is_file($full)) {
    http_response_code(404);
    exit('Niet gevonden.');
}
$mime = $isVideo ? (string) ($r['video_mime'] ?: 'video/webm') : ((@getimagesize($full)['mime'] ?? 'image/png'));
$size = filesize($full);
header('Content-Type: ' . $mime);
header('Cache-Control: private, max-age=3600');
header('Accept-Ranges: bytes');
// Bereikverzoeken zodat video's op elke browser kunnen spoelen.
if ($isVideo && isset($_SERVER['HTTP_RANGE']) && preg_match('/bytes=(\d*)-(\d*)/', (string) $_SERVER['HTTP_RANGE'], $m)) {
    $start = $m[1] === '' ? 0 : (int) $m[1];
    $end = $m[2] === '' ? $size - 1 : min((int) $m[2], $size - 1);
    if ($start > $end) { http_response_code(416); exit; }
    http_response_code(206);
    header("Content-Range: bytes {$start}-{$end}/{$size}");
    header('Content-Length: ' . ($end - $start + 1));
    $fh = fopen($full, 'rb');
    fseek($fh, $start);
    $left = $end - $start + 1;
    while ($left > 0 && !feof($fh)) { $chunk = fread($fh, (int) min(65536, $left)); echo $chunk; $left -= strlen($chunk); }
    fclose($fh);
    exit;
}
header('Content-Length: ' . $size);
readfile($full);
