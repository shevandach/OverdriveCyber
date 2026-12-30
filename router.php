<?php

declare(strict_types=1);

$distDir = __DIR__ . DIRECTORY_SEPARATOR . 'dist';
$uriPath = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$requested = $distDir . str_replace('/', DIRECTORY_SEPARATOR, $uriPath);

header('Cache-Control: no-store, no-cache, must-revalidate');
header('Pragma: no-cache');

if ($uriPath !== '/' && is_file($requested)) {
    return false;
}

header('Content-Type: text/html; charset=utf-8');
readfile($distDir . DIRECTORY_SEPARATOR . 'index.html');
