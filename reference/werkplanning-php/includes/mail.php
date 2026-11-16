<?php
declare(strict_types=1);

/**
 * Kleine SMTP-client zonder externe bibliotheken.
 * Ondersteunt STARTTLS (poort 587), SSL (poort 465) en AUTH LOGIN / PLAIN.
 */
final class SmtpMailer
{
    private $socket = null;
    private array $cfg;
    public string $lastError = '';

    public function __construct(array $cfg)
    {
        $this->cfg = $cfg;
    }

    public function send(string $toEmail, string $toName, string $subject, string $body, ?string $fromEmail = null, ?string $fromName = null, ?string $html = null): bool
    {
        $host = (string) ($this->cfg['host'] ?? '');
        $port = (int) ($this->cfg['port'] ?? 587);
        $secure = (string) ($this->cfg['secure'] ?? 'tls');
        $timeout = (int) ($this->cfg['timeout'] ?? 15);
        $fromEmail = $fromEmail ?: (string) ($this->cfg['from_email'] ?? '');
        $fromName = $fromName ?: (string) ($this->cfg['from_name'] ?? 'Werkplanning');

        if ($host === '' || $fromEmail === '') {
            $this->lastError = 'SMTP is nog niet ingesteld.';
            return false;
        }

        $target = ($secure === 'ssl' ? 'ssl://' : '') . $host . ':' . $port;
        $ctx = stream_context_create(['ssl' => ['verify_peer' => true, 'verify_peer_name' => true]]);
        $this->socket = @stream_socket_client($target, $errno, $errstr, $timeout, STREAM_CLIENT_CONNECT, $ctx);
        if (!$this->socket) {
            $this->lastError = "Verbinden met de mailserver lukte niet ($errstr)";
            return false;
        }
        stream_set_timeout($this->socket, $timeout);

        try {
            $this->expect('220');
            $this->cmd('EHLO ' . $this->heloName(), '250');

            if ($secure === 'tls') {
                $this->cmd('STARTTLS', '220');
                if (!stream_socket_enable_crypto($this->socket, true, STREAM_CRYPTO_METHOD_TLS_CLIENT)) {
                    throw new RuntimeException('Beveiligde verbinding (TLS) mislukte.');
                }
                $this->cmd('EHLO ' . $this->heloName(), '250');
            }

            $user = (string) ($this->cfg['user'] ?? '');
            $pass = (string) ($this->cfg['pass'] ?? '');
            if ($user !== '') {
                $this->cmd('AUTH LOGIN', '334');
                $this->cmd(base64_encode($user), '334');
                $this->cmd(base64_encode($pass), '235');
            }

            $this->cmd('MAIL FROM:<' . $fromEmail . '>', '250');
            $this->cmd('RCPT TO:<' . $toEmail . '>', '250');
            $this->cmd('DATA', '354');
            $this->write($this->message($toEmail, $toName, $subject, $body, $fromEmail, $fromName, $html) . "\r\n.\r\n");
            $this->expect('250');
            $this->cmd('QUIT', '221');
        } catch (Throwable $e) {
            $this->lastError = $e->getMessage();
            @fclose($this->socket);
            return false;
        }

        @fclose($this->socket);
        return true;
    }

    private function heloName(): string
    {
        $host = parse_url((string) config('base_url', ''), PHP_URL_HOST);
        return is_string($host) && $host !== '' ? $host : 'localhost';
    }

    /** Domein van de afzender, zodat Message-ID en From overeenkomen (DMARC-vriendelijk). */
    private function msgDomain(string $fromEmail): string
    {
        $at = strrpos($fromEmail, '@');
        return $at !== false ? substr($fromEmail, $at + 1) : $this->heloName();
    }

    private function message(string $toEmail, string $toName, string $subject, string $body, string $fromEmail, string $fromName, ?string $html = null): string
    {
        $encode = static fn(string $t): string => '=?UTF-8?B?' . base64_encode($t) . '?=';
        $headers = [
            'Date: ' . date('r'),
            'From: ' . $encode($fromName) . ' <' . $fromEmail . '>',
            'To: ' . ($toName !== '' ? $encode($toName) . ' ' : '') . '<' . $toEmail . '>',
            'Subject: ' . $encode($subject),
            'Reply-To: ' . $encode($fromName) . ' <' . $fromEmail . '>',
            'Message-ID: <' . time() . '.' . bin2hex(random_bytes(8)) . '@' . $this->msgDomain($fromEmail) . '>',
            'MIME-Version: 1.0',
            'Content-Language: nl',
            'Auto-Submitted: auto-generated',
            'X-Auto-Response-Suppress: All',
            'Precedence: transactional',
        ];
        if ($html === null) {
            $headers[] = 'Content-Type: text/plain; charset=UTF-8';
            $headers[] = 'Content-Transfer-Encoding: base64';
            return implode("\r\n", $headers) . "\r\n\r\n" . chunk_split(base64_encode($body));
        }
        $boundary = 'b_' . bin2hex(random_bytes(12));
        $headers[] = 'Content-Type: multipart/alternative; boundary="' . $boundary . '"';
        $parts = "--{$boundary}\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n"
            . chunk_split(base64_encode($body))
            . "--{$boundary}\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n"
            . chunk_split(base64_encode($html))
            . "--{$boundary}--";
        return implode("\r\n", $headers) . "\r\n\r\n" . $parts;
    }

    private function write(string $data): void
    {
        if (@fwrite($this->socket, $data) === false) {
            throw new RuntimeException('Schrijven naar de mailserver mislukte.');
        }
    }

    private function cmd(string $command, string $expected): void
    {
        $this->write($command . "\r\n");
        $this->expect($expected);
    }

    private function expect(string $code): string
    {
        $response = '';
        while (($line = fgets($this->socket, 1024)) !== false) {
            $response .= $line;
            if (strlen($line) < 4 || $line[3] === ' ') {
                break;
            }
        }
        if (!str_starts_with(trim($response), $code)) {
            throw new RuntimeException('Mailserver antwoordde: ' . trim($response));
        }
        return $response;
    }
}

/**
 * Verstuurt een e-mail zonder te loggen. Met $trackingToken komt er een HTML-versie
 * met trackingpixel bij.
 */
function send_mail_raw(string $toEmail, string $toName, string $subject, string $body, ?string $trackingToken, ?string &$error = null): bool
{
    $settings = app_settings();
    $mailer = new SmtpMailer((array) config('smtp', []));
    // Trackingpixel staat standaard uit: die verhoogt de spamscore. Aan te zetten in Instellingen (config.php blijft fallback).
    $pixel = !empty(app_settings()['mail_tracking']) ? $trackingToken : null;
    $html = delivery_html_body($body, $pixel, $subject);
    $ok = $mailer->send(
        $toEmail,
        $toName,
        $subject,
        $body,
        $settings['sender_email'] ?: null,
        $settings['sender_name'] ?: null,
        $html
    );
    if (!$ok) {
        $error = $mailer->lastError;
    }
    return $ok;
}

/**
 * Verstuurt een e-mail met de afzender uit de instellingen en houdt de poging bij
 * in het verzendlogboek. $meta: ['task_id' => ..., 'recipient_id' => ...]
 */
function send_mail(string $toEmail, string $toName, string $subject, string $body, ?string &$error = null, array $meta = []): bool
{
    $token = bin2hex(random_bytes(16));
    $error = null;
    $ok = send_mail_raw($toEmail, $toName, $subject, $body, $token, $error);
    $recipientId = $meta['recipient_id'] ?? null;
    if ($recipientId === null) {
        try {
            $u = db_one('SELECT id FROM users WHERE email = ?', [$toEmail]);
            $recipientId = $u['id'] ?? null;
        } catch (Throwable) {
        }
    }
    delivery_insert([
        'channel' => 'email',
        'status' => $ok ? 'sent' : 'failed',
        'recipient_id' => $recipientId,
        'recipient_email' => $toEmail,
        'recipient_name' => $toName,
        'subject' => $subject,
        'body' => $body,
        'task_id' => $meta['task_id'] ?? null,
        'error' => $ok ? null : ($error ?: 'Mislukt'),
        'tracking_token' => $token,
    ]);
    return $ok;
}

/** Verstuurt een sjabloon-e-mail. Geeft false terug als het sjabloon uitstaat. */
function send_template_mail(string $key, string $toEmail, string $toName, array $vars, ?string &$error = null, array $meta = []): bool
{
    $template = email_template($key);
    if (!$template || !$template['enabled']) {
        $error = 'Dit e-mailsjabloon staat uit.';
        return false;
    }
    $rendered = render_template($template, $vars);
    return send_mail($toEmail, $toName, $rendered['subject'], $rendered['body'], $error, $meta);
}
