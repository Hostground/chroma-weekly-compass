<?php
declare(strict_types=1);

/*
 * Verzendlogboek voor e-mails en pushmeldingen.
 *
 * Elke verzendpoging komt in delivery_log terecht, met status:
 *   sent      verstuurd
 *   failed    mislukt (kan opnieuw geprobeerd worden)
 *   retrying  wordt op dit moment opnieuw verstuurd (slot tegen dubbel versturen)
 *   skipped   niets te versturen (bv. geen toestellen gekoppeld)
 *
 * E-mails krijgen een onzichtbare trackingpixel (track.php) zodat zichtbaar wordt
 * wanneer ze geopend zijn.
 */

const DELIVERY_MAX_ATTEMPTS = 5;

function ensure_delivery_tables(): void
{
    static $done = false;
    if ($done) {
        return;
    }
    $done = true;
    try {
        db_run("CREATE TABLE IF NOT EXISTS delivery_log (
  id CHAR(36) NOT NULL PRIMARY KEY,
  channel ENUM('email','push','telegram') NOT NULL,
  status ENUM('sent','failed','retrying','skipped') NOT NULL,
  recipient_id CHAR(36) NULL,
  recipient_email VARCHAR(255) NULL,
  recipient_name VARCHAR(255) NOT NULL DEFAULT '',
  subject VARCHAR(255) NOT NULL DEFAULT '',
  body MEDIUMTEXT NOT NULL,
  payload TEXT NULL,
  task_id CHAR(36) NULL,
  error VARCHAR(1000) NULL,
  attempts INT NOT NULL DEFAULT 1,
  tracking_token CHAR(32) NULL,
  opened_at DATETIME NULL,
  last_opened_at DATETIME NULL,
  open_count INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_attempt_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY delivery_token_unique (tracking_token),
  KEY delivery_status_idx (status, created_at),
  KEY delivery_created_idx (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } catch (Throwable) {
    }
    try {
        $col = db_one("SHOW COLUMNS FROM delivery_log LIKE 'channel'");
        if ($col && !str_contains((string) $col['Type'], 'telegram')) {
            db_run("ALTER TABLE delivery_log MODIFY channel ENUM('email','push','telegram') NOT NULL");
        }
    } catch (Throwable) {
    }
}

function delivery_short(?string $text, int $max = 1000): ?string
{
    if ($text === null) {
        return null;
    }
    return mb_substr($text, 0, $max);
}

function delivery_insert(array $row): string
{
    ensure_delivery_tables();
    $id = uuid();
    try {
        db_run(
            'INSERT INTO delivery_log (id, channel, status, recipient_id, recipient_email, recipient_name, subject, body, payload, task_id, error, tracking_token)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
            [
                $id,
                $row['channel'],
                $row['status'],
                $row['recipient_id'] ?? null,
                $row['recipient_email'] ?? null,
                mb_substr((string) ($row['recipient_name'] ?? ''), 0, 255),
                mb_substr((string) ($row['subject'] ?? ''), 0, 255),
                (string) ($row['body'] ?? ''),
                $row['payload'] ?? null,
                $row['task_id'] ?? null,
                delivery_short($row['error'] ?? null),
                $row['tracking_token'] ?? null,
            ]
        );
    } catch (Throwable) {
        // Loggen mag het versturen nooit blokkeren.
    }
    return $id;
}

/** Trackinglink voor de pixel in een e-mail. */
function delivery_pixel_url(string $token): string
{
    return base_url('/track.php?t=' . rawurlencode($token));
}

/** Knoptekst op basis van het soort link. */
function mail_link_label(string $url): string
{
    if (str_contains($url, 'confirm.php')) return 'Taak bevestigen';
    if (str_contains($url, 'page=taak')) return 'Taak openen';
    if (str_contains($url, 'page=planning')) return 'Planning openen';
    if (preg_match('~reset|password|wachtwoord|invite~i', $url)) return 'Wachtwoord instellen';
    return 'Openen';
}

/** Zet platte tekst om naar een nette HTML-mail met knoppen in plaats van lange links. */
function delivery_html_body(string $text, ?string $token, string $subject = ''): string
{
    $s = app_settings();
    $company = (string) ($s['company_name'] ?? 'Werkplanning');
    $accent = '#16a34a';
    $font = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
    $links = [];
    $out = '';
    $para = [];
    $flush = function () use (&$para, &$out) {
        if ($para) {
            $out .= '<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#1f2937">' . implode('<br>', $para) . '</p>';
            $para = [];
        }
    };
    $row = null; // 1.10.35: afwezigheidsrij ("▸ kop" + ingesprongen vervolgregels)
    $closeRow = function () use (&$row, &$out) {
        if ($row === null) return;
        [$name, $meta] = array_pad(explode(' · ', $row['head'], 2), 2, '');
        $html = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-bottom:1px solid #e2e8f0;margin-bottom:6px"><tr>'
            . '<td style="padding:10px 4px 2px;font-size:15px;font-weight:700;color:#0f172a">' . e($name) . '</td>'
            . '<td align="right" style="padding:10px 4px 2px;font-size:13px;color:#64748b;white-space:nowrap">' . e($meta) . '</td></tr>';
        foreach ($row['sub'] as $i => $sub) {
            $style = $i === 0 ? 'font-size:14px;color:#334155' : 'font-size:13px;color:#64748b;font-style:italic';
            $html .= '<tr><td colspan="2" style="padding:0 4px ' . ($i === count($row['sub']) - 1 ? '10px' : '2px') . ';line-height:1.45;' . $style . '">' . e($sub) . '</td></tr>';
        }
        $out .= $html . '</table>';
        $row = null;
    };
    foreach (preg_split('/\r?\n/', $text) as $raw) {
        $line = trim($raw);
        if ($row !== null && preg_match('~^ {3}\S~', $raw)) { $row['sub'][] = $line; continue; }
        $closeRow();
        if (preg_match('~^▸\s*(.+)$~u', $line, $m)) { $flush(); $row = ['head' => $m[1], 'sub' => []]; continue; }
        if ($line === '') { $flush(); continue; }
        if (preg_match('~^(.*?)(https?://\S+)\s*$~u', $line, $m)) {
            $url = $m[2];
            $label = mail_link_label($url);
            $pre = rtrim(trim($m[1]), ': ');
            if ($pre !== '' && !preg_match('~^(bevestigen|taak bevestigen|link|open)$~i', $pre)) $para[] = e($pre);
            $flush();
            $links[] = [$label, $url];
            $out .= '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 18px"><tr><td style="border-radius:8px;background:' . $accent . '">'
                . '<a href="' . e($url) . '" style="display:inline-block;padding:11px 20px;font-family:' . $font . ';font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px">' . e($label) . ' &rarr;</a></td></tr></table>';
            continue;
        }
        if (preg_match('~^☐\s*(.+)$~u', $line, $m)) { // losse taak als checklistregel
            $flush();
            $out .= '<div style="margin:0;padding:9px 12px;border-bottom:1px solid #e2e8f0;font-size:15px;line-height:1.45;color:#1f2937">'
                . '<span style="display:inline-block;width:14px;height:14px;margin-right:10px;border:2px solid ' . $accent . ';border-radius:4px;vertical-align:-2px"></span>' . e($m[1]) . '</div>';
            continue;
        }
        if (preg_match('~^[•\-]\s*(.+)$~u', $line, $m)) { // taakregel in overzicht
            $flush();
            $out .= '<div style="margin:6px 0 4px;padding:12px 14px;border:1px solid #e2e8f0;border-left:4px solid ' . $accent . ';border-radius:8px;background:#f8fafc;font-size:15px;font-weight:700;color:#0f172a">' . e($m[1]) . '</div>';
            continue;
        }
        $para[] = e($line);
    }
    $closeRow();
    $flush();

    $fallback = '';
    if ($links) {
        $fallback = '<p style="margin:18px 0 0;font-size:12px;line-height:1.5;color:#94a3b8">Werkt een knop niet? Kopieer dan deze link in je browser:</p>';
        foreach ($links as [$label, $url]) {
            $fallback .= '<p style="margin:2px 0;font-size:12px;line-height:1.4;color:#94a3b8;word-break:break-all">' . e($label) . ': <a href="' . e($url) . '" style="color:#64748b">' . e($url) . '</a></p>';
        }
    }
    $pixel = $token ? '<img src="' . e(delivery_pixel_url($token)) . '" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px">' : '';
    $preheader = e(mb_substr(trim(preg_replace('~https?://\S+|\s+~u', ' ', $text)), 0, 110));

    return '<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' . e($subject) . '</title></head>'
        . '<body style="margin:0;padding:0;background:#f1f5f9;font-family:' . $font . '">'
        . '<div style="display:none;max-height:0;overflow:hidden;opacity:0">' . $preheader . '</div>'
        . '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f1f5f9"><tr><td align="center" style="padding:24px 12px">'
        . '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:580px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px">'
        . '<tr><td style="padding:18px 24px;border-bottom:3px solid ' . $accent . ';font-size:17px;font-weight:700;color:#0f172a">' . e($company) . '</td></tr>'
        . '<tr><td style="padding:24px">' . $out . $fallback . '</td></tr>'
        . '<tr><td style="padding:16px 24px;border-top:1px solid #e2e8f0;font-size:12px;line-height:1.5;color:#94a3b8">Je ontvangt dit automatische servicebericht omdat je een account hebt bij ' . e($company) . '. Verstuurd op ' . date('d-m-Y H:i') . '.</td></tr>'
        . '</table></td></tr></table>' . $pixel . '</body></html>';
}

/** Registreert het openen van een e-mail. */
function delivery_track_open(string $token): void
{
    if (!preg_match('/^[a-f0-9]{32}$/', $token)) {
        return;
    }
    ensure_delivery_tables();
    try {
        db_run(
            'UPDATE delivery_log
             SET open_count = open_count + 1,
                 opened_at = COALESCE(opened_at, UTC_TIMESTAMP()),
                 last_opened_at = UTC_TIMESTAMP()
             WHERE tracking_token = ?',
            [$token]
        );
    } catch (Throwable) {
    }
}

function delivery_row_out(array $r): array
{
    return [
        'id' => $r['id'],
        'channel' => $r['channel'],
        'status' => $r['status'],
        'recipientName' => $r['recipient_name'] !== '' ? $r['recipient_name'] : ($r['recipient_email'] ?? ''),
        'recipientEmail' => $r['recipient_email'],
        'subject' => $r['subject'],
        'body' => mb_substr((string) $r['body'], 0, 2000),
        'taskId' => $r['task_id'],
        'error' => $r['error'],
        'attempts' => (int) $r['attempts'],
        'openedAt' => utc_to_iso($r['opened_at']),
        'lastOpenedAt' => utc_to_iso($r['last_opened_at']),
        'openCount' => (int) $r['open_count'],
        'createdAt' => utc_to_iso($r['created_at']),
        'lastAttemptAt' => utc_to_iso($r['last_attempt_at']),
        'canRetry' => $r['status'] === 'failed' && (int) $r['attempts'] < DELIVERY_MAX_ATTEMPTS,
    ];
}

function delivery_list(string $filter, int $limit = 200): array
{
    ensure_delivery_tables();
    $where = '1=1';
    if ($filter === 'failed') {
        $where = "status = 'failed'";
    } elseif ($filter === 'opened') {
        $where = "channel = 'email' AND opened_at IS NOT NULL";
    } elseif ($filter === 'unopened') {
        $where = "channel = 'email' AND status = 'sent' AND opened_at IS NULL";
    } elseif ($filter === 'push') {
        $where = "channel = 'push'";
    } elseif ($filter === 'telegram') {
        $where = "channel = 'telegram'";
    } elseif ($filter === 'email') {
        $where = "channel = 'email'";
    }
    $limit = max(1, min(500, $limit));
    $rows = db_all("SELECT * FROM delivery_log WHERE $where ORDER BY created_at DESC LIMIT $limit");
    return array_map('delivery_row_out', $rows);
}

function delivery_stats(): array
{
    ensure_delivery_tables();
    $row = db_one(
        "SELECT
           SUM(status = 'failed') AS failed,
           SUM(channel = 'email' AND status = 'sent') AS emails_sent,
           SUM(channel = 'email' AND opened_at IS NOT NULL) AS emails_opened,
           SUM(channel = 'push' AND status = 'sent') AS pushes_sent,
           SUM(channel = 'telegram' AND status = 'sent') AS telegrams_sent
         FROM delivery_log WHERE created_at >= UTC_TIMESTAMP() - INTERVAL 30 DAY"
    ) ?? [];
    return [
        'failed' => (int) ($row['failed'] ?? 0),
        'emailsSent' => (int) ($row['emails_sent'] ?? 0),
        'emailsOpened' => (int) ($row['emails_opened'] ?? 0),
        'pushesSent' => (int) ($row['pushes_sent'] ?? 0),
        'telegramsSent' => (int) ($row['telegrams_sent'] ?? 0),
    ];
}

/**
 * Probeert een mislukte verzending opnieuw.
 * Veilig: enkel status 'failed', een slot voorkomt dubbel versturen bij dubbelklikken,
 * en er is een maximum aantal pogingen.
 */
function delivery_retry(string $id): array
{
    ensure_delivery_tables();
    $row = db_one('SELECT * FROM delivery_log WHERE id = ?', [$id]);
    if (!$row) {
        return ['ok' => false, 'error' => 'Dit bericht bestaat niet meer.'];
    }
    if ($row['status'] !== 'failed') {
        return ['ok' => false, 'error' => 'Enkel mislukte berichten kunnen opnieuw verstuurd worden.'];
    }
    if ((int) $row['attempts'] >= DELIVERY_MAX_ATTEMPTS) {
        return ['ok' => false, 'error' => 'Het maximum aantal pogingen is bereikt.'];
    }

    // Slot: enkel wie de status van failed naar retrying kan zetten, mag versturen.
    $stmt = db()->prepare("UPDATE delivery_log SET status = 'retrying' WHERE id = ? AND status = 'failed'");
    $stmt->execute([$id]);
    if ($stmt->rowCount() !== 1) {
        return ['ok' => false, 'error' => 'Dit bericht wordt al opnieuw verstuurd.'];
    }

    $err = null;
    $ok = false;
    $status = 'failed';

    try {
        if ($row['channel'] === 'email') {
            // Huidig e-mailadres opzoeken als de ontvanger nog bestaat.
            $email = (string) ($row['recipient_email'] ?? '');
            $name = (string) $row['recipient_name'];
            if ($row['recipient_id']) {
                $u = db_one('SELECT email, full_name, deactivated_at FROM users WHERE id = ?', [$row['recipient_id']]);
                if ($u && $u['deactivated_at'] !== null) {
                    $err = 'Deze gebruiker is gedeactiveerd.';
                } elseif ($u) {
                    $email = (string) $u['email'];
                    $name = (string) $u['full_name'];
                }
            }
            if ($err === null) {
                if ($email === '') {
                    $err = 'Geen e-mailadres bekend.';
                } else {
                    $ok = send_mail_raw($email, $name, (string) $row['subject'], (string) $row['body'], $row['tracking_token'], $err);
                }
            }
            $status = $ok ? 'sent' : 'failed';
        } elseif ($row['channel'] === 'telegram') {
            $payload = json_decode((string) ($row['payload'] ?? ''), true);
            $chat = (string) ($payload['chat_id'] ?? '');
            if ($chat === '') {
                $err = 'Geen Telegram-chat bekend.';
            } else {
                $ok = telegram_send($chat, (string) $row['body'], $err, false);
            }
            $status = $ok ? 'sent' : 'failed';
        } else {
            $payload = json_decode((string) ($row['payload'] ?? ''), true);
            $data = is_array($payload['data'] ?? null) ? $payload['data'] : [];
            if (!$row['recipient_id']) {
                $err = 'Geen ontvanger bekend.';
            } else {
                $sent = send_push_raw((string) $row['recipient_id'], (string) $row['subject'], (string) $row['body'], $data, $err);
                $ok = $sent > 0;
                if (!$ok && $err === null) {
                    $err = 'Geen toestellen meer gekoppeld.';
                }
            }
            $status = $ok ? 'sent' : 'failed';
        }
    } catch (Throwable $ex) {
        $err = $ex->getMessage();
        $status = 'failed';
    }

    db_run(
        'UPDATE delivery_log SET status = ?, error = ?, attempts = attempts + 1, last_attempt_at = UTC_TIMESTAMP() WHERE id = ?',
        [$status, $ok ? null : delivery_short($err ?? 'Mislukt'), $id]
    );

    return $ok ? ['ok' => true] : ['ok' => false, 'error' => $err ?? 'Opnieuw versturen mislukte.'];
}

/** Herstelt berichten die bleven hangen op 'retrying' (bv. door een time-out). */
function delivery_release_stuck(): void
{
    ensure_delivery_tables();
    try {
        db_run("UPDATE delivery_log SET status = 'failed', error = COALESCE(error, 'Onderbroken tijdens opnieuw versturen.')
                WHERE status = 'retrying' AND last_attempt_at < UTC_TIMESTAMP() - INTERVAL 10 MINUTE");
    } catch (Throwable) {
    }
}

/* ---------- Wachtrij (gebundelde taakmeldingen) ---------- */

function queue_list(): array
{
    ensure_digest_tables();
    ensure_assignee_tables();
    $rows = db_all(
        'SELECT q.id, q.user_id, q.task_id, q.send_after, q.created_at,
                u.full_name, u.email, t.title, t.starts_at, t.confirmed_at, t.assignee_id,
                (t.assignee_id = q.user_id OR EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = q.task_id AND ta.user_id = q.user_id)) AS is_assignee,
                EXISTS (SELECT 1 FROM task_assignees tc WHERE tc.task_id = q.task_id AND tc.user_id = q.user_id AND tc.confirmed_at IS NOT NULL) AS user_confirmed
         FROM notification_queue q
         LEFT JOIN users u ON u.id = q.user_id
         LEFT JOIN tasks t ON t.id = q.task_id
         ORDER BY q.send_after ASC, t.starts_at ASC'
    );
    return array_map(static function (array $r): array {
        $note = '';
        if ($r['title'] === null) {
            $note = 'Taak bestaat niet meer';
        } elseif (!(int) $r['is_assignee']) {
            $note = 'Taak staat niet meer op deze medewerker; wordt overgeslagen';
        } elseif ($r['confirmed_at'] !== null || (int) $r['user_confirmed']) {
            $note = 'Al bevestigd; wordt overgeslagen';
        } elseif (empty($r['email'])) {
            $note = 'Geen e-mailadres';
        }
        return [
            'id' => $r['id'],
            'userId' => $r['user_id'],
            'userName' => $r['full_name'] ?: ($r['email'] ?? 'Onbekend'),
            'taskId' => $r['task_id'],
            'taskTitle' => $r['title'] ?? '—',
            'startsAt' => utc_to_iso($r['starts_at']),
            'sendAfter' => utc_to_iso($r['send_after']),
            'createdAt' => utc_to_iso($r['created_at']),
            'note' => $note,
        ];
    }, $rows);
}

/** Verstuurt de wachtrij nu. Zonder userId: alles. */
function queue_send_now(?string $userId): array
{
    ensure_digest_tables();
    if ($userId) {
        db_run('UPDATE notification_queue SET send_after = UTC_TIMESTAMP() WHERE user_id = ?', [$userId]);
    } else {
        db_run('UPDATE notification_queue SET send_after = UTC_TIMESTAMP()');
    }
    return digest_process_due();
}

function queue_cancel(string $id): void
{
    ensure_digest_tables();
    db_run('DELETE FROM notification_queue WHERE id = ?', [$id]);
}
