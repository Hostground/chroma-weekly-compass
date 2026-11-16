<?php
declare(strict_types=1);

// Trackingpixel: registreert dat een e-mail geopend is en geeft een transparante GIF terug.
require __DIR__ . '/includes/bootstrap.php';

$token = (string) ($_GET['t'] ?? '');
if ($token !== '' && db_installed()) {
    delivery_track_open($token);
}

header('Content-Type: image/gif');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');
header('Expires: 0');
echo base64_decode('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7');
