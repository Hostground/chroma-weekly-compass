<?php
declare(strict_types=1);

/*
 * Aanmelden met vingerafdruk / gezichtsherkenning (WebAuthn / passkeys)
 * en "aangemeld blijven" (30 dagen). Zonder externe bibliotheken.
 */

const REMEMBER_COOKIE = 'werkplanning_remember';
const REMEMBER_DAYS = 30;

/** Maakt de benodigde tabellen aan als ze nog niet bestaan (eenmalig per request). */
function ensure_login_tables(): void
{
    static $done = false;
    if ($done) {
        return;
    }
    $done = true;
    try {
        db_run("CREATE TABLE IF NOT EXISTS remember_tokens (
  id CHAR(36) NOT NULL PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  selector CHAR(24) NOT NULL UNIQUE,
  validator_hash CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY remember_tokens_user_idx (user_id),
  CONSTRAINT remember_tokens_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        db_run("CREATE TABLE IF NOT EXISTS webauthn_credentials (
  id CHAR(36) NOT NULL PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  credential_id VARCHAR(512) NOT NULL UNIQUE,
  public_key TEXT NOT NULL,
  sign_count INT UNSIGNED NOT NULL DEFAULT 0,
  name VARCHAR(255) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_used_at DATETIME NULL,
  KEY webauthn_user_idx (user_id),
  CONSTRAINT webauthn_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } catch (Throwable) {
        // Database nog niet klaar; negeren.
    }
}

/* ---------- Aangemeld blijven ---------- */

function is_https(): bool
{
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
}

function remember_set_cookie(string $value, int $expires): void
{
    setcookie(REMEMBER_COOKIE, $value, [
        'expires' => $expires,
        'path' => '/',
        'secure' => is_https(),
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}

function remember_issue(string $userId): void
{
    ensure_login_tables();
    $selector = bin2hex(random_bytes(12));
    $validator = bin2hex(random_bytes(32));
    $expires = time() + REMEMBER_DAYS * 86400;
    db_run(
        'INSERT INTO remember_tokens (id, user_id, selector, validator_hash, expires_at) VALUES (?, ?, ?, ?, ?)',
        [uuid(), $userId, $selector, hash('sha256', $validator), gmdate('Y-m-d H:i:s', $expires)]
    );
    remember_set_cookie($selector . ':' . $validator, $expires);
}

/** Probeert aan te melden via het "aangemeld blijven"-cookie. Geeft user-id terug of null. */
function remember_consume(): ?string
{
    $raw = $_COOKIE[REMEMBER_COOKIE] ?? '';
    if (!is_string($raw) || !preg_match('/^([a-f0-9]{24}):([a-f0-9]{64})$/', $raw, $m)) {
        return null;
    }
    ensure_login_tables();
    $row = db_one('SELECT id, user_id, validator_hash, expires_at FROM remember_tokens WHERE selector = ? AND expires_at > UTC_TIMESTAMP()', [$m[1]]);
    if (!$row || !hash_equals((string) $row['validator_hash'], hash('sha256', $m[2]))) {
        remember_set_cookie('', time() - 3600);
        return null;
    }
    // Geen rotatie meer: gelijktijdige verzoeken (meerdere tabbladen, app die
    // ontwaakt) gebruikten anders allemaal hetzelfde oude token en logden uit.
    // Wel rollende geldigheid: elk gebruik geeft opnieuw 30 dagen.
    $expires = time() + REMEMBER_DAYS * 86400;
    db_run('UPDATE remember_tokens SET expires_at = ? WHERE id = ?', [gmdate('Y-m-d H:i:s', $expires), $row['id']]);
    remember_set_cookie($raw, $expires);
    return (string) $row['user_id'];
}

function remember_forget(): void
{
    $raw = $_COOKIE[REMEMBER_COOKIE] ?? '';
    if (is_string($raw) && preg_match('/^([a-f0-9]{24}):/', $raw, $m)) {
        try {
            ensure_login_tables();
            db_run('DELETE FROM remember_tokens WHERE selector = ?', [$m[1]]);
        } catch (Throwable) {
        }
    }
    remember_set_cookie('', time() - 3600);
}

/* ---------- Hulpfuncties ---------- */

function b64u_encode(string $bin): string
{
    return rtrim(strtr(base64_encode($bin), '+/', '-_'), '=');
}

function b64u_decode(string $s): string
{
    $r = base64_decode(strtr($s, '-_', '+/') . str_repeat('=', (4 - strlen($s) % 4) % 4), true);
    return $r === false ? '' : $r;
}

function webauthn_rp_id(): string
{
    $host = (string) ($_SERVER['HTTP_HOST'] ?? 'localhost');
    return strtolower(preg_replace('/:\d+$/', '', $host) ?? $host);
}

function webauthn_origin(): string
{
    return (is_https() ? 'https' : 'http') . '://' . ($_SERVER['HTTP_HOST'] ?? 'localhost');
}

/** Minimale CBOR-decoder (voldoende voor WebAuthn). */
function cbor_decode(string $data, int &$pos = 0): mixed
{
    if ($pos >= strlen($data)) {
        throw new RuntimeException('CBOR te kort');
    }
    $ib = ord($data[$pos++]);
    $major = $ib >> 5;
    $info = $ib & 0x1f;
    if ($info < 24) {
        $val = $info;
    } elseif ($info === 24) {
        $val = ord($data[$pos]);
        $pos += 1;
    } elseif ($info === 25) {
        $val = unpack('n', substr($data, $pos, 2))[1];
        $pos += 2;
    } elseif ($info === 26) {
        $val = unpack('N', substr($data, $pos, 4))[1];
        $pos += 4;
    } elseif ($info === 27) {
        $val = unpack('J', substr($data, $pos, 8))[1];
        $pos += 8;
    } else {
        throw new RuntimeException('CBOR niet ondersteund');
    }
    switch ($major) {
        case 0: return $val;
        case 1: return -1 - $val;
        case 2:
        case 3:
            $s = substr($data, $pos, $val);
            $pos += $val;
            return $s;
        case 4:
            $a = [];
            for ($i = 0; $i < $val; $i++) {
                $a[] = cbor_decode($data, $pos);
            }
            return $a;
        case 5:
            $m = [];
            for ($i = 0; $i < $val; $i++) {
                $k = cbor_decode($data, $pos);
                $m[$k] = cbor_decode($data, $pos);
            }
            return $m;
        case 6: return cbor_decode($data, $pos);
        case 7:
            if ($info === 20) return false;
            if ($info === 21) return true;
            return null;
    }
    throw new RuntimeException('CBOR ongeldig');
}

function der_len(int $len): string
{
    if ($len < 128) {
        return chr($len);
    }
    $b = ltrim(pack('N', $len), "\0");
    return chr(0x80 | strlen($b)) . $b;
}

function der_int(string $bytes): string
{
    $bytes = ltrim($bytes, "\0");
    if ($bytes === '' || (ord($bytes[0]) & 0x80)) {
        $bytes = "\0" . $bytes;
    }
    return "\x02" . der_len(strlen($bytes)) . $bytes;
}

/** Zet een COSE-sleutel om naar PEM (ES256 of RS256). */
function cose_to_pem(array $cose): string
{
    $kty = $cose[1] ?? null;
    $alg = $cose[3] ?? null;
    if ($kty === 2 && $alg === -7) {
        $x = $cose[-2] ?? '';
        $y = $cose[-3] ?? '';
        if (strlen($x) !== 32 || strlen($y) !== 32) {
            throw new RuntimeException('Ongeldige sleutel');
        }
        $der = hex2bin('3059301306072a8648ce3d020106082a8648ce3d030107034200') . "\x04" . $x . $y;
    } elseif ($kty === 3 && $alg === -257) {
        $seq = der_int((string) $cose[-1]) . der_int((string) $cose[-2]);
        $rsa = "\x30" . der_len(strlen($seq)) . $seq;
        $bit = "\x03" . der_len(strlen($rsa) + 1) . "\0" . $rsa;
        $algo = hex2bin('300d06092a864886f70d0101010500');
        $body = $algo . $bit;
        $der = "\x30" . der_len(strlen($body)) . $body;
    } else {
        throw new RuntimeException('Sleuteltype niet ondersteund');
    }
    return "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode($der), 64, "\n") . "-----END PUBLIC KEY-----\n";
}

function webauthn_check_client_data(string $clientDataJson, string $type): void
{
    $cd = json_decode($clientDataJson, true);
    $expected = $_SESSION['webauthn_challenge'] ?? '';
    unset($_SESSION['webauthn_challenge']);
    if (!is_array($cd) || ($cd['type'] ?? '') !== $type) {
        throw new RuntimeException('Ongeldig antwoord van het toestel.');
    }
    if (!is_string($expected) || $expected === '' || !hash_equals($expected, (string) ($cd['challenge'] ?? ''))) {
        throw new RuntimeException('Verlopen poging, probeer opnieuw.');
    }
    if (($cd['origin'] ?? '') !== webauthn_origin()) {
        throw new RuntimeException('Onverwacht adres.');
    }
}

/** Controleert authenticatorData, geeft [flags, signCount, rest] terug. */
function webauthn_parse_auth_data(string $authData): array
{
    if (strlen($authData) < 37) {
        throw new RuntimeException('Ongeldige gegevens.');
    }
    if (!hash_equals(hash('sha256', webauthn_rp_id(), true), substr($authData, 0, 32))) {
        throw new RuntimeException('Verkeerd domein.');
    }
    $flags = ord($authData[32]);
    if (!($flags & 0x01)) {
        throw new RuntimeException('Aanraking niet bevestigd.');
    }
    if (!($flags & 0x04)) {
        throw new RuntimeException('Vingerafdruk of schermvergrendeling niet bevestigd.');
    }
    $count = unpack('N', substr($authData, 33, 4))[1];
    return [$flags, $count, substr($authData, 37)];
}

function webauthn_new_challenge(): string
{
    $c = b64u_encode(random_bytes(32));
    $_SESSION['webauthn_challenge'] = $c;
    return $c;
}

function webauthn_register_options(array $user): array
{
    ensure_login_tables();
    $existing = db_all('SELECT credential_id FROM webauthn_credentials WHERE user_id = ?', [$user['id']]);
    return [
        'challenge' => webauthn_new_challenge(),
        'rp' => ['id' => webauthn_rp_id(), 'name' => (string) app_settings()['company_name']],
        'user' => [
            'id' => b64u_encode((string) $user['id']),
            'name' => (string) $user['email'],
            'displayName' => (string) ($user['full_name'] ?: $user['email']),
        ],
        'pubKeyCredParams' => [['type' => 'public-key', 'alg' => -7], ['type' => 'public-key', 'alg' => -257]],
        'authenticatorSelection' => [
            'authenticatorAttachment' => 'platform',
            'residentKey' => 'required',
            'requireResidentKey' => true,
            'userVerification' => 'required',
        ],
        'attestation' => 'none',
        'timeout' => 60000,
        'excludeCredentials' => array_map(static fn($r) => ['type' => 'public-key', 'id' => $r['credential_id']], $existing),
    ];
}

function webauthn_register(array $user, array $in): void
{
    ensure_login_tables();
    $clientData = b64u_decode((string) ($in['clientDataJSON'] ?? ''));
    $attObj = b64u_decode((string) ($in['attestationObject'] ?? ''));
    webauthn_check_client_data($clientData, 'webauthn.create');
    $att = cbor_decode($attObj);
    if (!is_array($att) || !isset($att['authData'])) {
        throw new RuntimeException('Ongeldige registratie.');
    }
    [$flags, $count, $rest] = webauthn_parse_auth_data((string) $att['authData']);
    if (!($flags & 0x40)) {
        throw new RuntimeException('Geen sleutel ontvangen.');
    }
    $idLen = unpack('n', substr($rest, 16, 2))[1];
    $credId = substr($rest, 18, $idLen);
    $pos = 0;
    $cose = cbor_decode(substr($rest, 18 + $idLen), $pos);
    if (!is_array($cose)) {
        throw new RuntimeException('Ongeldige sleutel.');
    }
    $pem = cose_to_pem($cose);
    $name = mb_substr(trim((string) ($in['name'] ?? '')), 0, 120) ?: 'Toestel';
    db_run(
        'INSERT INTO webauthn_credentials (id, user_id, credential_id, public_key, sign_count, name) VALUES (?, ?, ?, ?, ?, ?)',
        [uuid(), $user['id'], b64u_encode($credId), $pem, $count, $name]
    );
}

function webauthn_login_options(): array
{
    return [
        'challenge' => webauthn_new_challenge(),
        'rpId' => webauthn_rp_id(),
        'userVerification' => 'required',
        'timeout' => 60000,
        'allowCredentials' => [],
    ];
}

/** Controleert een aanmelding en geeft het user-id terug. */
function webauthn_login(array $in): string
{
    ensure_login_tables();
    $credId = (string) ($in['id'] ?? '');
    $clientData = b64u_decode((string) ($in['clientDataJSON'] ?? ''));
    $authData = b64u_decode((string) ($in['authenticatorData'] ?? ''));
    $sig = b64u_decode((string) ($in['signature'] ?? ''));
    $row = db_one(
        'SELECT c.id, c.user_id, c.public_key, c.sign_count, u.deactivated_at FROM webauthn_credentials c JOIN users u ON u.id = c.user_id WHERE c.credential_id = ?',
        [$credId]
    );
    if (!$row) {
        unset($_SESSION['webauthn_challenge']);
        throw new RuntimeException('Deze vingerafdruk is niet (meer) gekoppeld. Meld je aan met je wachtwoord en stel ze opnieuw in.');
    }
    if ($row['deactivated_at'] !== null) {
        throw new RuntimeException('Dit account is gedeactiveerd.');
    }
    webauthn_check_client_data($clientData, 'webauthn.get');
    [, $count] = webauthn_parse_auth_data($authData);
    $ok = openssl_verify($authData . hash('sha256', $clientData, true), $sig, (string) $row['public_key'], OPENSSL_ALGO_SHA256);
    if ($ok !== 1) {
        throw new RuntimeException('Vingerafdruk kon niet gecontroleerd worden.');
    }
    if ($count > 0 && $count <= (int) $row['sign_count']) {
        throw new RuntimeException('Deze sleutel lijkt gekopieerd. Stel je vingerafdruk opnieuw in.');
    }
    db_run('UPDATE webauthn_credentials SET sign_count = ?, last_used_at = UTC_TIMESTAMP() WHERE id = ?', [$count, $row['id']]);
    return (string) $row['user_id'];
}
