<?php
declare(strict_types=1);
require __DIR__ . '/includes/bootstrap.php';
$name = 'Werkplanning';
try { if (db_installed()) { $s = app_settings(); $name = (string) ($s['company_name'] ?: $name); } } catch (Throwable $e) {}
header('Content-Type: application/manifest+json; charset=utf-8');
header('Cache-Control: no-cache');
$v = app_version();
echo json_encode([
    'id' => '/',
    'name' => $name,
    'short_name' => mb_substr($name, 0, 12),
    'description' => 'Planning en opvolging van taken',
    'start_url' => '/?page=planning',
    'scope' => '/',
    'display' => 'standalone',
    'orientation' => 'portrait',
    'background_color' => '#fbf9f5',
    'theme_color' => '#fbf9f5',
    'lang' => 'nl',
    'shortcuts' => [
        ['name' => 'Mijn planning', 'short_name' => 'Planning', 'url' => '/?page=planning&pwa=planning', 'icons' => [['src' => "/assets/icons/icon-192.png?v=$v", 'sizes' => '192x192']]],
        ['name' => 'Nieuwe taak', 'short_name' => 'Nieuwe taak', 'url' => '/?page=planning&pwa=nieuw', 'icons' => [['src' => "/assets/icons/icon-192.png?v=$v", 'sizes' => '192x192']]],
        ['name' => 'Probleem melden', 'short_name' => 'Melden', 'url' => '/?page=planning&pwa=melden', 'icons' => [['src' => "/assets/icons/icon-192.png?v=$v", 'sizes' => '192x192']]],
        ['name' => 'Tikklok', 'short_name' => 'Tikklok', 'url' => '/?page=planning&pwa=tikklok', 'icons' => [['src' => "/assets/icons/icon-192.png?v=$v", 'sizes' => '192x192']]],
    ],
    'icons' => [
        ['src' => "/assets/icons/splash-192.png?v=$v", 'sizes' => '192x192', 'type' => 'image/png', 'purpose' => 'any'],
        ['src' => "/assets/icons/splash-512.png?v=$v", 'sizes' => '512x512', 'type' => 'image/png', 'purpose' => 'any'],
        ['src' => "/assets/icons/icon-192-maskable.png?v=$v", 'sizes' => '192x192', 'type' => 'image/png', 'purpose' => 'maskable'],
        ['src' => "/assets/icons/icon-512-maskable.png?v=$v", 'sizes' => '512x512', 'type' => 'image/png', 'purpose' => 'maskable'],
    ],
], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
