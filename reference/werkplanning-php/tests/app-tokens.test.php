<?php
declare(strict_types=1);

require_once __DIR__ . '/../includes/app-tokens.php';

$fail = 0;
$assert = static function (bool $ok, string $msg) use (&$fail): void {
    echo ($ok ? 'PASS' : 'FAIL') . ": $msg\n";
    if (!$ok) $fail++;
};
$tok = str_repeat('ab', 32);

$assert(app_token_from_server(['HTTP_X_APP_TOKEN' => $tok]) === $tok, 'sleutel uit X-App-Token');
$assert(app_token_from_server(['HTTP_AUTHORIZATION' => 'Bearer ' . $tok]) === $tok, 'sleutel uit Authorization: Bearer');
$assert(app_token_from_server([]) === null, 'geen header -> geen sleutel');
$assert(app_token_from_server(['HTTP_X_APP_TOKEN' => 'abc']) === null, 'te korte sleutel wordt geweigerd');
$assert(app_token_from_server(['HTTP_X_APP_TOKEN' => str_repeat('zz', 32)]) === null, 'niet-hex sleutel wordt geweigerd');

$assert(app_is_app_request(['HTTP_X_APP_CLIENT' => 'werkplanning-app']) === true, 'app-header -> app-verzoek');
$assert(app_is_app_request(['REQUEST_METHOD' => 'POST']) === false, 'gewone browser (cookie) is geen app-verzoek, CSRF blijft verplicht');
$assert(app_is_app_request(['REQUEST_METHOD' => 'OPTIONS', 'HTTP_ACCESS_CONTROL_REQUEST_HEADERS' => 'content-type, x-app-client']) === true, 'voorafgaande controle voor de app wordt herkend');
$assert(app_is_app_request(['REQUEST_METHOD' => 'OPTIONS']) === false, 'andere OPTIONS is geen app-verzoek');
$assert(strlen(app_token_hash($tok)) === 64 && app_token_hash($tok) !== $tok, 'sleutel wordt alleen gehasht bewaard');

exit($fail > 0 ? 1 : 0);
