<?php
declare(strict_types=1);

/** Geeft het Firebase service-account als array terug: eerst uit de instellingen, anders uit het bestand. */
function firebase_service_account(): ?array
{
    $json = app_settings()['firebase_service_account'] ?? null;
    if ($json) {
        $sa = json_decode((string) $json, true);
        if (is_array($sa) && !empty($sa['client_email']) && !empty($sa['private_key'])) {
            return $sa;
        }
    }
    $file = (string) config('firebase.service_account_file', '');
    if ($file !== '' && is_file($file)) {
        $sa = json_decode((string) file_get_contents($file), true);
        if (is_array($sa) && !empty($sa['client_email']) && !empty($sa['private_key'])) {
            return $sa;
        }
    }
    return null;
}

function push_configured(): bool
{
    return firebase_service_account() !== null && (string) config('firebase.project_id', '') !== '';
}

function push_web_configured(): bool
{
    return (string) config('firebase.web_api_key', '') !== ''
        && (string) config('firebase.app_id', '') !== ''
        && (string) config('firebase.vapid_key', '') !== ''
        && (string) config('firebase.project_id', '') !== '';
}

function base64url(string $data): string
{
    return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
}

/** Haalt een OAuth-token op met het Firebase service-account. */
function fcm_access_token(?string &$error = null): ?string
{
    static $cached = null;
    static $expires = 0;
    if ($cached !== null && $expires > time() + 60) {
        return $cached;
    }
    $sa = firebase_service_account();
    if ($sa === null) {
        $error = 'Het Firebase service-account ontbreekt of is ongeldig.';
        return null;
    }
    $now = time();
    $header = base64url(json_encode(['alg' => 'RS256', 'typ' => 'JWT']));
    $claims = base64url(json_encode([
        'iss' => $sa['client_email'],
        'scope' => 'https://www.googleapis.com/auth/firebase.messaging',
        'aud' => 'https://oauth2.googleapis.com/token',
        'iat' => $now,
        'exp' => $now + 3600,
    ]));
    $signature = '';
    $pem = str_replace(['\\r\\n', '\\n', "\r\n", "\r"], "\n", trim((string) $sa['private_key']));
    $key = @openssl_pkey_get_private($pem);
    if ($key === false || !@openssl_sign($header . '.' . $claims, $signature, $key, OPENSSL_ALGO_SHA256)) {
        while (openssl_error_string() !== false) {}
        $error = 'De privésleutel in het service-account is ongeldig. Plak het volledige JSON-bestand van Firebase opnieuw.';
        return null;
    }
    $jwt = $header . '.' . $claims . '.' . base64url($signature);

    $response = http_post_form('https://oauth2.googleapis.com/token', [
        'grant_type' => 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        'assertion' => $jwt,
    ]);
    $data = json_decode((string) $response, true);
    if (!is_array($data) || empty($data['access_token'])) {
        $detail = is_array($data) ? (string) ($data['error_description'] ?? $data['error'] ?? '') : '';
        $error = 'Firebase gaf geen toegangstoken terug' . ($detail !== '' ? ': ' . $detail : '.');
        return null;
    }
    $cached = (string) $data['access_token'];
    $expires = $now + (int) ($data['expires_in'] ?? 3600);
    return $cached;
}

function http_post_form(string $url, array $fields): string|false
{
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => http_build_query($fields),
        CURLOPT_TIMEOUT => 15,
    ]);
    $out = curl_exec($ch);
    return $out;
}

/** Stuurt een pushmelding naar alle toestellen van een gebruiker. Geeft het aantal geslaagde verzendingen terug. */
function send_push_raw(string $userId, string $title, string $body, array $data = [], ?string &$error = null): int
{
    if (!push_configured()) {
        $error = 'De meldingsdienst is nog niet ingesteld.';
        return 0;
    }
    $token = fcm_access_token($error);
    if ($token === null) {
        return 0;
    }
    $projectId = (string) config('firebase.project_id', '');
    $subs = db_all('SELECT id, token FROM push_subscriptions WHERE user_id = ?', [$userId]);
    $sent = 0;
    foreach ($subs as $sub) {
        $payload = json_encode([
            'message' => [
                'token' => $sub['token'],
                // Alleen 'data': de service worker toont zelf precies één melding.
                'data' => array_map('strval', $data + [
                    'title' => $title,
                    'body' => $body,
                    'icon' => '/assets/icons/icon-192.png',
                    'url' => isset($data['taskId']) ? '/?page=taak&id=' . $data['taskId'] : (string) ($data['path'] ?? '/?page=planning'),
                    'tag' => isset($data['taskId']) ? 'taak-' . $data['taskId'] : 'wp-' . md5($title . '|' . $body),
                ]),
                'webpush' => ['headers' => ['Urgency' => 'high', 'TTL' => '86400']],
            ],
        ]);
        $ch = curl_init("https://fcm.googleapis.com/v1/projects/{$projectId}/messages:send");
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $payload,
            CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $token, 'Content-Type: application/json'],
            CURLOPT_TIMEOUT => 15,
        ]);
        $response = curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        if ($status >= 200 && $status < 300) {
            $sent++;
        } elseif ($status === 404 || $status === 400) {
            // Verlopen toestel: opruimen.
            db_run('DELETE FROM push_subscriptions WHERE id = ?', [$sub['id']]);
        } else {
            $msg = json_decode((string) $response, true)['error']['message'] ?? '';
            $error = 'Melding versturen mislukte (' . $status . ')' . ($msg !== '' ? ': ' . $msg : '.');
        }
    }
    if ($sent === 0 && $error === null) {
        $error = 'Geen toestel met meldingen gevonden.';
    }
    return $sent;
}

/** Verstuurt een pushmelding en houdt de poging bij in het verzendlogboek. */
function send_push(string $userId, string $title, string $body, array $data = [], ?string &$error = null): int
{
    $error = null;
    $sent = send_push_raw($userId, $title, $body, $data, $error);
    $hasDevices = false;
    $name = '';
    try {
        $hasDevices = (bool) db_one('SELECT id FROM push_subscriptions WHERE user_id = ? LIMIT 1', [$userId]);
        $u = db_one('SELECT full_name, email FROM users WHERE id = ?', [$userId]);
        $name = (string) ($u['full_name'] ?: ($u['email'] ?? ''));
    } catch (Throwable) {
    }
    if ($sent > 0) {
        $status = 'sent';
    } elseif (!$hasDevices && push_configured()) {
        $status = 'skipped';
    } else {
        $status = 'failed';
    }
    delivery_insert([
        'channel' => 'push',
        'status' => $status,
        'recipient_id' => $userId,
        'recipient_name' => $name,
        'subject' => $title,
        'body' => $body,
        'payload' => json_encode(['data' => $data], JSON_UNESCAPED_UNICODE),
        'task_id' => isset($data['taskId']) ? (string) $data['taskId'] : null,
        'error' => $sent > 0 ? null : $error,
    ]);
    return $sent;
}

/**
 * Bericht bij een nieuwe toewijzing.
 * Wordt niet meteen verstuurd: de taak gaat in de wachtrij en vertrekt een uur later,
 * samen met de andere nieuwe taken van diezelfde medewerker (zie includes/digest.php).
 */
function notify_assignment(array $task, ?array $assignee): void
{
    if (!$assignee || empty($assignee['id'])) {
        return;
    }
    queue_task_notification((string) $task['id'], (string) $assignee['id']);
}

/** Verstuurt het bericht voor één taak meteen (gebruikt door de herinneringsknop). */
function notify_assignment_now(array $task, ?array $assignee): void
{
    $settings = app_settings();
    if (!$settings['notify_on_assign'] || !$assignee || empty($assignee['email'])) {
        return;
    }
    $vars = task_mail_vars($task, $assignee, $settings);
    $err = null;
    if (user_wants_channel((string) $assignee['id'], 'assign', 'email')) send_template_mail('task_assigned', (string) $assignee['email'], (string) $assignee['full_name'], $vars, $err);
    if (user_wants_channel((string) $assignee['id'], 'assign', 'push')) send_push((string) $assignee['id'], 'Nieuwe taak: ' . $task['title'], task_push_body($task), ['taskId' => $task['id']], $err);
}

/** Uitgebreide tekst voor een taak-pushmelding: datum, tijd, adres en korte omschrijving. */
function task_push_body(array $task): string
{
    $lines = [];
    $start = $task['starts_at'] ?? null;
    if ($start) {
        $when = '📅 ' . ucfirst(nl_date($start));
        if (!task_is_all_day($task)) $when .= ' om ' . nl_time($start);
        if (!task_is_all_day($task) && !empty($task['ends_at'])) {
            $when .= ' – ' . nl_time($task['ends_at']);
        }
        $lines[] = $when;
    }
    if (!empty($task['address'])) {
        $lines[] = '📍 ' . $task['address'];
    }
    $desc = trim(preg_replace('/\s+/', ' ', (string) ($task['description'] ?? '')));
    if ($desc !== '') {
        $lines[] = 'ℹ️ ' . (mb_strlen($desc) > 120 ? mb_substr($desc, 0, 117) . '…' : $desc);
    }
    return $lines ? implode("\n", $lines) : (string) ($task['title'] ?? '');
}

/**
 * Bericht bij een bevestiging.
 * Niet meteen versturen: de bevestiging gaat 15 minuten in de wachtrij, zodat
 * meerdere bevestigingen van dezelfde medewerker in één e-mail vertrekken (zie digest.php).
 */
function notify_confirmation(array $task, array $confirmer): void
{
    if (!app_settings()['notify_on_confirm'] && !(telegram_settings()['notify_confirms'] && telegram_settings()['group_chat_id'] !== '')) {
        return;
    }
    queue_confirmation((string) ($task['id'] ?? ''), (string) ($confirmer['id'] ?? ''));
}

function task_mail_vars(array $task, ?array $person, array $settings): array
{
    $assigneeId = (string) ($task['assignee_id'] ?? ($person['id'] ?? ''));
    $taskId = (string) ($task['id'] ?? '');
    return [
        'naam' => $person['full_name'] ?? '',
        'taak' => $task['title'] ?? '',
        'datum' => nl_date($task['starts_at'] ?? null),
        'tijd' => task_is_all_day($task) ? '' : nl_time($task['starts_at'] ?? null),
        'adres' => $task['address'] ?? '',
        'bedrijf' => $settings['company_name'],
        'link' => base_url('/?page=taak&id=' . $taskId),
        'bevestig_link' => ($taskId !== '' && $assigneeId !== '') ? confirm_link($taskId, $assigneeId) : '',
    ];
}
