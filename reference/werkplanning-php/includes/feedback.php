<?php
declare(strict_types=1);

/**
 * 1.8.60: Problemen en verbeterideeën van gebruikers, met screenshot,
 * schermopname, laatste stappen en toestelgegevens.
 */

const FEEDBACK_STATUS = [
    'new' => 'Nieuw',
    'busy' => 'Bezig',
    'solved' => 'Opgelost',
    'rejected' => 'Afgewezen',
];
const FEEDBACK_MAX_VIDEO = 40 * 1024 * 1024;

function ensure_feedback_tables(): void
{
    static $done = false;
    if ($done) {
        return;
    }
    $done = true;
    try {
        db_run("CREATE TABLE IF NOT EXISTS feedback_reports (
  id CHAR(36) NOT NULL PRIMARY KEY,
  kind VARCHAR(16) NOT NULL DEFAULT 'problem',
  message TEXT NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'new',
  admin_note TEXT NULL,
  user_id CHAR(36) NULL,
  user_name VARCHAR(255) NULL,
  user_role VARCHAR(32) NULL,
  page_url VARCHAR(1024) NULL,
  app_version VARCHAR(32) NULL,
  context_json MEDIUMTEXT NULL,
  steps_json MEDIUMTEXT NULL,
  screenshot_path VARCHAR(512) NULL,
  video_path VARCHAR(512) NULL,
  video_mime VARCHAR(64) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL,
  KEY feedback_status_idx (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } catch (Throwable) {
    }
    try {
        $cols = array_column(db_all('SHOW COLUMNS FROM app_settings'), 'Field');
        if (!in_array('feedback_email', $cols, true)) {
            db_run('ALTER TABLE app_settings ADD COLUMN feedback_email VARCHAR(191) NULL');
        }
    } catch (Throwable) {
    }
}

function feedback_email(): string
{
    ensure_feedback_tables();
    try {
        $r = db_one('SELECT feedback_email FROM app_settings WHERE id = 1');
        return trim((string) ($r['feedback_email'] ?? ''));
    } catch (Throwable) {
        return '';
    }
}

/** Bewaart de screenshot (PNG/JPEG) of video (webm/mp4). Geeft [pad, mime] terug of null. */
function feedback_store_file(?array $file, string $id, string $kind): ?array
{
    if (!$file || ($file['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE || empty($file['tmp_name'])) {
        return null;
    }
    if (($file['error'] ?? UPLOAD_ERR_OK) !== UPLOAD_ERR_OK) {
        throw new RuntimeException($kind === 'video' ? 'De schermopname kwam niet goed door (te groot?).' : 'De screenshot kwam niet goed door.');
    }
    $tmp = (string) $file['tmp_name'];
    if ($kind === 'shot') {
        if ((int) $file['size'] > 15 * 1024 * 1024) throw new RuntimeException('De screenshot is te groot.');
        $info = @getimagesize($tmp);
        if ($info === false) throw new RuntimeException('De screenshot is geen afbeelding.');
        $mime = (string) $info['mime'];
        $ext = $mime === 'image/png' ? 'png' : 'jpg';
    } else {
        if ((int) $file['size'] > FEEDBACK_MAX_VIDEO) throw new RuntimeException('De schermopname is groter dan 40 MB.');
        $head = (string) file_get_contents($tmp, false, null, 0, 12);
        if (str_starts_with($head, "\x1A\x45\xDF\xA3")) {
            $mime = 'video/webm'; $ext = 'webm';
        } elseif (substr($head, 4, 4) === 'ftyp') {
            $mime = 'video/mp4'; $ext = 'mp4';
        } else {
            throw new RuntimeException('De schermopname heeft een onbekend formaat.');
        }
    }
    $dir = uploads_root() . '/feedback';
    if (!is_dir($dir) && !mkdir($dir, 0775, true) && !is_dir($dir)) {
        throw new RuntimeException('De map voor meldingen kon niet aangemaakt worden.');
    }
    $name = $id . '-' . $kind . '.' . $ext;
    if (!move_uploaded_file($tmp, $dir . '/' . $name)) {
        throw new RuntimeException('Opslaan van een bijlage mislukte.');
    }
    return ['feedback/' . $name, $mime];
}

function feedback_admin_ids(): array
{
    try {
        return array_column(db_all("SELECT DISTINCT u.id FROM users u JOIN user_roles r ON r.user_id = u.id WHERE r.role = 'admin' AND u.deactivated_at IS NULL"), 'id');
    } catch (Throwable) {
        return [];
    }
}

/** Beheerders krijgen een melding in de app + push; het ingestelde adres een e-mail. */
function feedback_notify(array $r): void
{
    $kindLabel = $r['kind'] === 'idea' ? 'idee' : 'probleem';
    $title = 'Nieuw ' . $kindLabel . ' van ' . $r['user_name'];
    $short = mb_substr(preg_replace('/\s+/', ' ', (string) $r['message']) ?? '', 0, 140);
    foreach (feedback_admin_ids() as $aid) {
        notif_add((string) $aid, 'feedback', $title, $short, (string) $r['user_name']);
        $err = null;
        try {
            send_push((string) $aid, $title, $short, ['url' => '/?page=meldingen&id=' . $r['id']], $err);
        } catch (Throwable) {
        }
    }
    if (function_exists('telegram_group_event')) {
        telegram_group_event('feedback', '<b>' . tg_escape(ucfirst($kindLabel)) . '</b> van ' . tg_escape((string) $r['user_name']) . "\n" . tg_escape($short) . "\n" . tg_escape(base_url('/?page=meldingen&id=' . $r['id'])));
    }
    $to = feedback_email();
    if ($to === '' || !filter_var($to, FILTER_VALIDATE_EMAIL)) {
        return;
    }
    $ctx = json_decode((string) ($r['context_json'] ?? ''), true) ?: [];
    $steps = json_decode((string) ($r['steps_json'] ?? ''), true) ?: [];
    $lines = [];
    $lines[] = ucfirst($kindLabel) . ' gemeld door ' . $r['user_name'] . ' (' . (ROLE_LABEL[$r['user_role']] ?? $r['user_role']) . ')';
    $lines[] = '';
    $lines[] = (string) $r['message'];
    $lines[] = '';
    $lines[] = 'Pagina: ' . $r['page_url'];
    $lines[] = 'Versie: ' . $r['app_version'];
    foreach (['browser' => 'Browser', 'os' => 'Systeem', 'screen' => 'Scherm', 'viewport' => 'Venster', 'online' => 'Online', 'standalone' => 'Als app', 'language' => 'Taal'] as $k => $lbl) {
        if (isset($ctx[$k])) $lines[] = $lbl . ': ' . (is_bool($ctx[$k]) ? ($ctx[$k] ? 'ja' : 'nee') : (string) $ctx[$k]);
    }
    if ($steps) {
        $lines[] = '';
        $lines[] = 'Laatste stappen:';
        foreach (array_slice($steps, -15) as $s) {
            $lines[] = '- ' . ($s['t'] ?? '') . ' ' . ($s['type'] ?? '') . ': ' . mb_substr((string) ($s['text'] ?? ''), 0, 160);
        }
    }
    $lines[] = '';
    $lines[] = ($r['screenshot_path'] ? 'Met screenshot. ' : '') . ($r['video_path'] ? 'Met schermopname. ' : '') . 'Bekijk alles op:';
    $lines[] = base_url('/?page=meldingen&id=' . $r['id']);
    $err = null;
    try {
        send_mail($to, 'Beheerder', '[' . app_settings()['company_name'] . '] ' . $title, implode("\n", $lines), $err);
    } catch (Throwable) {
    }
}

function feedback_row_out(array $r, bool $full = false): array
{
    $out = [
        'id' => $r['id'],
        'kind' => $r['kind'],
        'message' => $r['message'],
        'status' => $r['status'],
        'status_label' => FEEDBACK_STATUS[$r['status']] ?? $r['status'],
        'user_name' => $r['user_name'],
        'user_role' => ROLE_LABEL[$r['user_role']] ?? $r['user_role'],
        'page_url' => $r['page_url'],
        'app_version' => $r['app_version'],
        'created_at' => utc_to_iso($r['created_at']),
        'has_shot' => !empty($r['screenshot_path']),
        'has_video' => !empty($r['video_path']),
        'admin_note' => $r['admin_note'],
    ];
    if ($full) {
        $out['context'] = json_decode((string) ($r['context_json'] ?? ''), true) ?: new stdClass();
        $out['steps'] = json_decode((string) ($r['steps_json'] ?? ''), true) ?: [];
        $out['shot_url'] = $out['has_shot'] ? '/feedback-file.php?id=' . $r['id'] . '&f=shot' : null;
        $out['video_url'] = $out['has_video'] ? '/feedback-file.php?id=' . $r['id'] . '&f=video' : null;
    }
    return $out;
}
