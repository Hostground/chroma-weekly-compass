<?php
/**
 * Kopieer dit bestand naar config.php en vul je eigen gegevens in.
 */

return [
    // --- Database (MySQL 8 / MariaDB 10.5+) ---
    'db' => [
        'host' => 'localhost',
        'port' => 3306,
        'name' => 'werkplanning',
        'user' => 'werkplanning',
        'pass' => '',
        'charset' => 'utf8mb4',
    ],

    // --- Adres van de applicatie, zonder slash op het einde ---
    'base_url' => 'https://planning.voorbeeld.be',

    // --- E-mail via SMTP ---
    'smtp' => [
        'host' => 'smtp.voorbeeld.be',
        'port' => 587,
        // 'tls' (STARTTLS, poort 587), 'ssl' (poort 465) of 'none'
        'secure' => 'tls',
        'user' => 'planning@voorbeeld.be',
        'pass' => '',
        // Standaard afzender; kan overschreven worden in Instellingen.
        'from_email' => 'planning@voorbeeld.be',
        'from_name' => 'Werkplanning',
        'timeout' => 15,
    ],

    // --- Google Maps ---
    'maps' => [
        // Sleutel voor de kaart in de browser (met verwijzerbeperking op je domein).
        'browser_key' => '',
        // Sleutel voor adres zoeken/geocoderen vanaf de server (zonder verwijzerbeperking).
        'server_key' => '',
    ],

    // --- Pushmeldingen (Firebase Cloud Messaging) ---
    'firebase' => [
        'web_api_key' => '',
        'project_id' => '',
        'app_id' => '',   // vorm: 1:123456789:web:abcdef
        'vapid_key' => '',
        // Pad naar het service-account JSON-bestand van Firebase (buiten de webroot bewaren).
        'service_account_file' => __DIR__ . '/storage/firebase-service-account.json',
    ],

    // --- Opslag van foto's (buiten de webroot aangeraden) ---
    'uploads_dir' => __DIR__ . '/storage/uploads',

    // --- Gebundelde meldingen ---
    // Nieuwe taken worden verzameld en pas na dit aantal minuten in één bericht verstuurd.
    'digest' => [
        'delay_minutes' => 60,
    ],

    // Sleutel om cron.php via een URL te mogen starten (laat leeg als je het via de server draait).
    'cron_key' => '',

    // --- Tijdzone en taal ---
    'timezone' => 'Europe/Brussels',
];
