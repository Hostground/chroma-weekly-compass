<?php
declare(strict_types=1);

/**
 * Persoonlijke voorkeuren per gebruiker ("Mijn account").
 * Bewaard als JSON in users.notify_prefs. Ontbrekende sleutels = standaardwaarde.
 */

/** Soorten meldingen met standaardkanalen en uitleg (tooltip). */
const NOTIFY_KINDS = [
    'assign' => ['label' => 'Nieuwe taak voor mij', 'who' => 'all',
        'tip' => 'Je krijgt dit wanneer een planner een taak voor jou inplant. Meerdere taken kort na elkaar worden gebundeld. Bevat datum, uur en locatie, met een link om te bevestigen.',
        'default' => ['email' => true, 'push' => true, 'telegram' => false]],
    'reminder' => ['label' => 'Herinnering om te bevestigen', 'who' => 'all',
        'tip' => 'Een planner stuurt je een herinnering voor een taak die je nog niet bevestigd hebt. De planner kiest het kanaal; staat dat kanaal hier uit, dan krijg je ze daar niet.',
        'default' => ['email' => true, 'push' => true, 'telegram' => true]],
    'avant' => ['label' => 'Avant onderhoud nodig', 'who' => 'avant',
        'tip' => 'Je krijgt dit één keer zodra de urenteller van de Avant 530 het onderhoud (elke 8 uur) bereikt. Na "Onderhoud uitgevoerd" begint de teller opnieuw.',
        'default' => ['email' => true, 'push' => true, 'telegram' => false]],
    'confirms' => ['label' => 'Taak bevestigd', 'who' => 'planner',
        'tip' => 'Je krijgt dit wanneer medewerkers hun taken bevestigen. Bevestigingen kort na elkaar worden samen in één bericht gestuurd.',
        'default' => ['email' => true, 'push' => false, 'telegram' => false]],
    'reports' => ['label' => 'Nieuw probleem gemeld', 'who' => 'planner',
        'tip' => 'Je krijgt dit wanneer iemand via de knop "Problemen" iets meldt, met de titel en omschrijving van het probleem.',
        'default' => ['email' => true, 'push' => true, 'telegram' => false]],
    'weekly' => ['label' => 'Weekplanning', 'who' => 'all', 'channels' => ['email'],
        'tip' => 'Een overzicht van jouw taken voor de komende week, per e-mail.',
        'default' => ['email' => true, 'push' => false, 'telegram' => false]],
    'monthly' => ['label' => 'Maandoverzicht automatische taken', 'who' => 'planner', 'channels' => ['email'],
        'tip' => 'Elke 1e van de maand een overzicht van alle automatische (terugkerende) taken.',
        'default' => ['email' => true, 'push' => false, 'telegram' => false]],
    'absence_submitted' => ['label' => 'Nieuwe afwezigheid ingegeven', 'who' => 'planner', 'channels' => ['email'],
        'tip' => 'Je krijgt een gebundelde e-mail zodra een medewerker afwezigheid of verlof ingeeft (met waarschuwing bij geplande taken).',
        'default' => ['email' => true, 'push' => false, 'telegram' => false]],
    'absence_weekly' => ['label' => 'Overzicht afwezigheden komende 30 dagen', 'who' => 'planner', 'channels' => ['email'],
        'tip' => "Elke maandagochtend om 8:00 uur een overzicht per e-mail van alle collega's die de komende 30 dagen afwezig zijn.",
        'default' => ['email' => true, 'push' => false, 'telegram' => false]],
    'task_message' => ['label' => 'Berichten over taken', 'who' => 'all', 'channels' => ['push'],
        'tip' => 'Je krijgt een melding wanneer iemand een vraag of bericht plaatst bij een van jouw taken.',
        'default' => ['email' => false, 'push' => true, 'telegram' => false]],
];
const NOTIFY_CHANNELS = ['email' => 'E-mail', 'push' => 'Push', 'telegram' => 'Telegram'];

function ensure_account_columns(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    try {
        $cols = array_column(db_all('SHOW COLUMNS FROM users'), 'Field');
        if (!in_array('notify_prefs', $cols, true)) {
            db_run('ALTER TABLE users ADD COLUMN notify_prefs TEXT NULL');
        }
        if (!in_array('cal_prefs', $cols, true)) {
            db_run('ALTER TABLE users ADD COLUMN cal_prefs TEXT NULL');
        }
        if (!in_array('cal_color', $cols, true)) {
            db_run('ALTER TABLE users ADD COLUMN cal_color VARCHAR(16) NULL');
        }
        if (!in_array('notify_admin', $cols, true)) {
            db_run('ALTER TABLE users ADD COLUMN notify_admin TEXT NULL');
        }
        if (!in_array('overdue_seen_at', $cols, true)) {
            db_run('ALTER TABLE users ADD COLUMN overdue_seen_at DATETIME NULL');
        }
    } catch (Throwable) {
    }
    ensure_telegram_columns();
}

function user_prefs(string $userId): array
{
    ensure_account_columns();
    static $cache = [];
    if (isset($cache[$userId])) return $cache[$userId];
    $prefs = [];
    foreach (NOTIFY_KINDS as $k => $def) $prefs[$k] = $def['default'];
    try {
        $row = db_one('SELECT notify_prefs FROM users WHERE id = ?', [$userId]);
        $data = json_decode((string) ($row['notify_prefs'] ?? ''), true);
        if (is_array($data)) {
            // Oud formaat (vlakke true/false) omzetten.
            $legacy = ['assign' => ['email', 'push'], 'confirms' => ['email'], 'reports' => ['email'], 'tg_confirms' => ['telegram', 'confirms'], 'tg_reports' => ['telegram', 'reports']];
            foreach ($data as $k => $v) {
                if (is_array($v) && isset(NOTIFY_KINDS[$k])) {
                    foreach (NOTIFY_CHANNELS as $c => $_) if (array_key_exists($c, $v)) $prefs[$k][$c] = (bool) $v[$c];
                } elseif (!is_array($v) && isset($legacy[$k])) {
                    if (str_starts_with($k, 'tg_')) $prefs[$legacy[$k][1]]['telegram'] = (bool) $v;
                    else foreach ($legacy[$k] as $c) $prefs[$k][$c] = (bool) $v;
                }
            }
        }
    } catch (Throwable) {
    }
    return $cache[$userId] = $prefs;
}

/** Wil deze gebruiker meldingen van deze soort via dit kanaal? */
function user_wants_channel(string $userId, string $kind, string $channel): bool
{
    $lock = $channel === 'email' ? (user_mail_locks($userId)[$kind] ?? '') : '';
    return mail_pref_resolve($lock, user_prefs($userId)[$kind][$channel] ?? null, true);
}

/** Voorrang: beheerder (force_on/force_off) > eigen keuze > standaard. Puur, getest. */
function mail_pref_resolve(string $lock, ?bool $own, bool $default): bool
{
    if ($lock === 'force_on') return true;
    if ($lock === 'force_off') return false;
    return $own ?? $default;
}

/** Beheerdersregels voor e-mail per soort: [kind => 'force_on'|'force_off']. */
function user_mail_locks(string $userId): array
{
    ensure_account_columns();
    static $cache = [];
    if (isset($cache[$userId])) return $cache[$userId];
    $out = [];
    try {
        $row = db_one('SELECT notify_admin FROM users WHERE id = ?', [$userId]);
        $out = clean_mail_locks(json_decode((string) ($row['notify_admin'] ?? ''), true));
    } catch (Throwable) {
    }
    return $cache[$userId] = $out;
}

function clean_mail_locks($in): array
{
    $out = [];
    if (!is_array($in)) return $out;
    foreach ($in as $k => $v) {
        if (isset(NOTIFY_KINDS[$k]) && in_array($v, ['force_on', 'force_off'], true)) $out[$k] = $v;
    }
    return $out;
}

/** Achterwaarts compatibel: oude sleutels. 'tg_x' = Telegram voor x, anders: enig kanaal aan. */
function user_wants(string $userId, string $key): bool
{
    if (str_starts_with($key, 'tg_')) return user_wants_channel($userId, substr($key, 3), 'telegram');
    $p = user_prefs($userId)[$key] ?? null;
    return $p === null ? true : in_array(true, $p, true);
}

/** Kan deze gebruiker deze soort ontvangen (rol/recht)? */
function notify_kind_visible(string $who, string $userId, bool $planner): bool
{
    if ($who === 'planner') return $planner;
    if ($who === 'avant') return function_exists('has_permission') && has_permission('avant', $userId);
    return true;
}


/** Kalenderfilters per gebruiker (server-side, volgt het account). */
function user_cal_prefs(string $userId): array
{
    ensure_account_columns();
    $def = ['person' => '', 'creator' => '', 'dotColor' => '', 'status' => '', 'type' => '', 'q' => '', 'colors' => false, 'wide' => false, 'style' => ''];
    try {
        $row = db_one('SELECT cal_prefs FROM users WHERE id = ?', [$userId]);
        $data = json_decode((string) ($row['cal_prefs'] ?? ''), true);
        if (is_array($data)) {
            foreach ($def as $k => $v) {
                if (array_key_exists($k, $data)) $def[$k] = is_bool($v) ? (bool) $data[$k] : mb_substr((string) $data[$k], 0, 100);
            }
        }
        $def['user_colors'] = clean_cal_colors(is_array($data) ? ($data['user_colors'] ?? []) : []);
    } catch (Throwable) {
        $def['user_colors'] = [];
    }
    if (!$def['user_colors']) $def['user_colors'] = new stdClass();
    return $def;
}

/** Persoonlijke kleuren: alleen sleutels (id of type:x) met #rrggbb, max 200. */
function clean_cal_colors($in): array
{
    $out = [];
    if (!is_array($in)) return $out;
    foreach ($in as $k => $v) {
        $k = (string) $k; $v = (string) $v;
        if ($k === '' || strlen($k) > 64 || !preg_match('/^[A-Za-z0-9:_-]+$/', $k)) continue;
        if (!preg_match('/^#[0-9a-fA-F]{6}$/', $v)) continue;
        $out[$k] = $v;
        if (count($out) >= 200) break;
    }
    return $out;
}

/** Ingestelde kalenderkleuren: [user_id => '#rrggbb']. */
function user_cal_colors(): array
{
    ensure_account_columns();
    $out = [];
    try {
        foreach (db_all("SELECT id, cal_color FROM users WHERE cal_color IS NOT NULL AND cal_color <> ''") as $r) {
            $out[$r['id']] = $r['cal_color'];
        }
    } catch (Throwable) {
    }
    return $out;
}
