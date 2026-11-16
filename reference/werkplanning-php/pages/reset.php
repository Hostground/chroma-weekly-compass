<?php
declare(strict_types=1);
require_once __DIR__ . '/../includes/layout.php';

$token = (string) ($_GET['token'] ?? ($_POST['token'] ?? ''));
$error = '';
$done = false;

if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
    $password = (string) ($_POST['password'] ?? '');
    $repeat = (string) ($_POST['password2'] ?? '');
    if (!csrf_check($_POST['csrf'] ?? null)) {
        $error = 'Beveiligingscontrole mislukt. Probeer opnieuw.';
    } elseif (strlen($password) < 8) {
        $error = 'Kies een wachtwoord van minstens 8 tekens.';
    } elseif ($password !== $repeat) {
        $error = 'De twee wachtwoorden zijn niet gelijk.';
    } else {
        $userId = consume_reset_token($token);
        if ($userId === null) {
            $error = 'Deze link is verlopen of al gebruikt. Vraag een nieuwe aan.';
        } else {
            db_run('UPDATE users SET password_hash = ? WHERE id = ?', [password_hash($password, PASSWORD_DEFAULT), $userId]);
            $done = true;
        }
    }
}

auth_page_start('Nieuw wachtwoord');
?>
<h1 class="auth-title">Nieuw wachtwoord</h1>
<?php if ($done): ?>
  <p class="notice">Je wachtwoord is aangepast. Je kunt je nu aanmelden.</p>
  <a class="btn btn-block" href="/?page=login">Naar aanmelden</a>
<?php else: ?>
  <p class="auth-sub">Kies een nieuw wachtwoord voor je account.</p>
  <?php if ($error !== ''): ?><p class="error"><?= e($error) ?></p><?php endif; ?>
  <form method="post">
    <input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>">
    <input type="hidden" name="token" value="<?= e($token) ?>">
    <div class="field">
      <label for="password">Nieuw wachtwoord</label>
      <input id="password" name="password" type="password" autocomplete="new-password" required>
    </div>
    <div class="field">
      <label for="password2">Herhaal het wachtwoord</label>
      <input id="password2" name="password2" type="password" autocomplete="new-password" required>
    </div>
    <button class="btn btn-block" type="submit">Opslaan</button>
  </form>
  <div class="auth-links"><a href="/?page=login">Terug naar aanmelden</a></div>
<?php endif; ?>
<?php auth_page_end(); ?>
