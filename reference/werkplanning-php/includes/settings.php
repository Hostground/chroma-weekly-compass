<?php
declare(strict_types=1);

/** Extra kolommen voor koppelingen (Maps, Firebase, SMTP). Worden automatisch toegevoegd aan bestaande installaties. */
function settings_extra_columns(): array
{
    return [
        'maps_browser_key' => 'VARCHAR(255) NULL',
        'maps_server_key' => 'VARCHAR(255) NULL',
        'firebase_web_api_key' => 'VARCHAR(255) NULL',
        'firebase_project_id' => 'VARCHAR(191) NULL',
        'firebase_app_id' => 'VARCHAR(191) NULL',
        'firebase_vapid_key' => 'VARCHAR(512) NULL',
        'firebase_service_account' => 'TEXT NULL',
        'smtp_host' => 'VARCHAR(191) NULL',
        'smtp_port' => 'INT NULL',
        'smtp_secure' => 'VARCHAR(8) NULL',
        'smtp_user' => 'VARCHAR(191) NULL',
        'smtp_pass' => 'VARCHAR(255) NULL',
        'confirm_secret' => 'VARCHAR(128) NULL',
        'gemini_api_key' => 'VARCHAR(255) NULL',
        'absence_requires_approval' => 'TINYINT(1) NOT NULL DEFAULT 0',
        'todo_mobile_style' => "VARCHAR(16) NOT NULL DEFAULT 'tworow'",
        'absence_view_planner' => "VARCHAR(16) NOT NULL DEFAULT 'calendar'",
        'absence_view_staff' => "VARCHAR(16) NOT NULL DEFAULT 'tabs'",
        'absence_view_switch' => 'TINYINT(1) NOT NULL DEFAULT 1',
        'monthly_remind_hours' => 'INT NOT NULL DEFAULT 24',
        'mail_tracking' => 'TINYINT(1) NULL',
    ];
}

/** Voegt ontbrekende koppelingskolommen toe aan app_settings (eenmalig per request). */
function ensure_settings_columns(): void
{
    static $done = false;
    if ($done) {
        return;
    }
    $done = true;
    try {
        $existing = array_column(db_all('SHOW COLUMNS FROM app_settings'), 'Field');
    } catch (Throwable) {
        return; // Tabel bestaat (nog) niet.
    }
    foreach (settings_extra_columns() as $column => $definition) {
        if (!in_array($column, $existing, true)) {
            try {
                db_run("ALTER TABLE app_settings ADD COLUMN {$column} {$definition}");
            } catch (Throwable) {
                // Kolom bestaat ondertussen toch; negeren.
            }
        }
    }
}

/** 1.8.124: weergaves van de afwezigheidspagina. */
function absence_view_valid(string $v): string
{
    return in_array($v, ['tabs', 'calendar', 'dashboard'], true) ? $v : 'tabs';
}

/** Toegelaten gsm-weergaves voor vaste/extra taken. */
function todo_mobile_style_valid(string $v): string
{
    return in_array($v, ['tworow', 'cards', 'grouped'], true) ? $v : 'tworow';
}

/** Herinneringsinterval maandoverzicht in uren: 0 = geen herinneringen, anders 1 tot 720. */
function monthly_remind_hours_valid($v): int
{
    $h = (int) $v;
    return $h <= 0 ? 0 : min(720, $h);
}

function default_settings(): array
{
    return [
        'company_name' => 'Werkplanning',
        'logo_url' => null,
        'day_start_hour' => 7,
        'day_end_hour' => 19,
        'default_task_duration_minutes' => 120,
        'notify_on_assign' => true,
        'notify_on_confirm' => false,
        'absence_requires_approval' => false,
        'todo_mobile_style' => 'tworow',
        'absence_view_planner' => 'calendar',
        'absence_view_staff' => 'tabs',
        'absence_view_switch' => true,
        'monthly_remind_hours' => 24,
        'mail_tracking' => (bool) config('mail_tracking', false),
        'language' => 'nl',
        'timezone' => (string) config('timezone', 'Europe/Brussels'),
        'date_format' => 'dd-MM-yyyy',
        'sender_name' => 'Werkplanning',
        'sender_email' => null,
        'maps_browser_key' => (string) config('maps.browser_key', '') ?: null,
        'maps_server_key' => (string) config('maps.server_key', '') ?: null,
        'firebase_web_api_key' => (string) config('firebase.web_api_key', '') ?: null,
        'firebase_project_id' => (string) config('firebase.project_id', '') ?: null,
        'firebase_app_id' => (string) config('firebase.app_id', '') ?: null,
        'firebase_vapid_key' => (string) config('firebase.vapid_key', '') ?: null,
        'firebase_service_account' => null,
        'smtp_host' => (string) config('smtp.host', '') ?: null,
        'smtp_port' => (int) config('smtp.port', 587) ?: null,
        'smtp_secure' => (string) config('smtp.secure', 'tls') ?: null,
        'smtp_user' => (string) config('smtp.user', '') ?: null,
        'smtp_pass' => (string) config('smtp.pass', '') ?: null,
    ];
}

function app_settings(bool $refresh = false): array
{
    static $cache = null;
    if ($cache !== null && !$refresh) {
        return $cache;
    }
    ensure_settings_columns();
    $row = null;
    try {
        $row = db_one('SELECT * FROM app_settings WHERE id = 1');
    } catch (Throwable) {
        $row = null;
    }
    if (!$row) {
        $cache = default_settings();
        apply_settings_to_config($cache);
        return $cache;
    }
    $str = static fn($v) => $v !== null && $v !== '' ? (string) $v : null;
    $cache = [
        'company_name' => (string) $row['company_name'],
        'logo_url' => $str($row['logo_url']),
        'day_start_hour' => (int) $row['day_start_hour'],
        'day_end_hour' => (int) $row['day_end_hour'],
        'default_task_duration_minutes' => (int) $row['default_task_duration_minutes'],
        'notify_on_assign' => (bool) $row['notify_on_assign'],
        'notify_on_confirm' => (bool) $row['notify_on_confirm'],
        'absence_requires_approval' => (bool) (int) ($row['absence_requires_approval'] ?? 0),
        'todo_mobile_style' => todo_mobile_style_valid((string) ($row['todo_mobile_style'] ?? '')),
        'absence_view_planner' => absence_view_valid((string) ($row['absence_view_planner'] ?? 'calendar')),
        'absence_view_staff' => absence_view_valid((string) ($row['absence_view_staff'] ?? 'tabs')),
        'absence_view_switch' => (bool) (int) ($row['absence_view_switch'] ?? 1),
        'monthly_remind_hours' => monthly_remind_hours_valid($row['monthly_remind_hours'] ?? 24),
        'mail_tracking' => isset($row['mail_tracking']) && $row['mail_tracking'] !== null ? (bool) (int) $row['mail_tracking'] : (bool) config('mail_tracking', false),
        'language' => (string) $row['language'],
        'timezone' => (string) $row['timezone'],
        'date_format' => (string) $row['date_format'],
        'sender_name' => (string) $row['sender_name'],
        'sender_email' => $str($row['sender_email']),
        'maps_browser_key' => $str($row['maps_browser_key'] ?? null),
        'maps_server_key' => $str($row['maps_server_key'] ?? null),
        'firebase_web_api_key' => $str($row['firebase_web_api_key'] ?? null),
        'firebase_project_id' => $str($row['firebase_project_id'] ?? null),
        'firebase_app_id' => $str($row['firebase_app_id'] ?? null),
        'firebase_vapid_key' => $str($row['firebase_vapid_key'] ?? null),
        'firebase_service_account' => $str($row['firebase_service_account'] ?? null),
        'smtp_host' => $str($row['smtp_host'] ?? null),
        'smtp_port' => isset($row['smtp_port']) && $row['smtp_port'] !== null ? (int) $row['smtp_port'] : null,
        'smtp_secure' => $str($row['smtp_secure'] ?? null),
        'smtp_user' => $str($row['smtp_user'] ?? null),
        'smtp_pass' => $str($row['smtp_pass'] ?? null),
        'gemini_api_key' => $str($row['gemini_api_key'] ?? null),
    ];
    apply_settings_to_config($cache);
    return $cache;
}

/** Zet de instellingen uit de database door naar de configuratie, zodat bestaande config()-aanroepen ze meenemen. */
function apply_settings_to_config(array $settings): void
{
    $set = static function (string $path, $value): void {
        if ($value === null || $value === '') {
            return;
        }
        $parts = explode('.', $path);
        $ref = &$GLOBALS['config'];
        foreach ($parts as $i => $part) {
            if ($i === count($parts) - 1) {
                $ref[$part] = $value;
            } else {
                if (!isset($ref[$part]) || !is_array($ref[$part])) {
                    $ref[$part] = [];
                }
                $ref = &$ref[$part];
            }
        }
        unset($ref);
    };
    $set('maps.browser_key', $settings['maps_browser_key'] ?? null);
    $set('maps.server_key', $settings['maps_server_key'] ?? null);
    $set('firebase.web_api_key', $settings['firebase_web_api_key'] ?? null);
    $set('firebase.project_id', $settings['firebase_project_id'] ?? null);
    $set('firebase.app_id', $settings['firebase_app_id'] ?? null);
    $set('firebase.vapid_key', $settings['firebase_vapid_key'] ?? null);
    $set('smtp.host', $settings['smtp_host'] ?? null);
    $set('smtp.port', $settings['smtp_port'] ?? null);
    $set('smtp.secure', $settings['smtp_secure'] ?? null);
    $set('smtp.user', $settings['smtp_user'] ?? null);
    $set('smtp.pass', $settings['smtp_pass'] ?? null);
    $set('smtp.from_email', $settings['sender_email'] ?? null);
    $set('smtp.from_name', $settings['sender_name'] ?? null);
}

/** Instellingen die veilig naar de browser mogen (geen wachtwoorden of serversleutels). */
function public_settings(): array
{
    $settings = app_settings();
    unset($settings['smtp_pass'], $settings['firebase_service_account'], $settings['maps_server_key'], $settings['gemini_api_key']);
    return $settings;
}

function email_templates(): array
{
    return db_all('SELECT `key`, category, display_name, subject, body, enabled FROM email_templates ORDER BY category, `key`');
}

function email_template(string $key): ?array
{
    return db_one('SELECT `key`, category, display_name, subject, body, enabled FROM email_templates WHERE `key` = ?', [$key]);
}

/** Zet "1 afwezigheid(en)" om naar "1 afwezigheid" en "3 afwezigheid(en)" naar "3 afwezigheden". */
function nl_plural_fix(string $text): string
{
    $text = preg_replace_callback('/\b(\d+)(\s+)afwezigheid\(en\)/u',
        static fn($m) => $m[1] . $m[2] . ((int) $m[1] === 1 ? 'afwezigheid' : 'afwezigheden'), $text);
    return str_replace('afwezigheid(en)', 'afwezigheden', $text);
}

/** Vervangt {{plaatshouders}} in onderwerp en tekst. */
function render_template(array $template, array $vars): array
{
    $replace = static function (string $text) use ($vars): string {
        // Geen vaste tijd: laat " om {{tijd}}" volledig weg.
        if (array_key_exists('tijd', $vars) && (string) $vars['tijd'] === '') {
            $text = preg_replace('/\s*(om|vanaf|rond)\s+\{\{tijd\}\}/u', '', $text);
            $text = str_replace('{{tijd}}', '', $text);
        }
        foreach ($vars as $key => $value) {
            $text = str_replace('{{' . $key . '}}', (string) $value, $text);
        }
        return nl_plural_fix($text);
    };
    return [
        'subject' => $replace((string) $template['subject']),
        'body' => $replace((string) $template['body']),
    ];
}
