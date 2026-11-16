<?php
declare(strict_types=1);
require_once __DIR__ . '/../includes/layout.php';

$error = '';
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
    if (!csrf_check($_POST['csrf'] ?? null)) {
        $error = 'Beveiligingscontrole mislukt. Probeer opnieuw.';
    } elseif (attempt_login((string) ($_POST['email'] ?? ''), (string) ($_POST['password'] ?? ''), !empty($_POST['remember']))) {
        $ret = safe_return($_SESSION['return_to'] ?? null);
        unset($_SESSION['return_to']);
        redirect($ret ?? '/?page=planning');
    } else {
        $error = 'E-mailadres of wachtwoord klopt niet.';
    }
}

auth_page_start('Aanmelden');
?>
<h1 class="auth-title">Aanmelden</h1>
<p class="auth-sub">Meld je aan om je planning te bekijken.</p>
<?php if ($error !== ''): ?><p class="error"><?= e($error) ?></p><?php endif; ?>
<form method="post">
  <input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>">
  <div class="field">
    <label for="email">E-mailadres</label>
    <input id="email" name="email" type="email" autocomplete="email" required value="<?= e((string) ($_POST['email'] ?? '')) ?>">
  </div>
  <div class="field">
    <label for="password">Wachtwoord</label>
    <input id="password" name="password" type="password" autocomplete="current-password" required>
  </div>
  <label class="check-row">
    <input type="checkbox" name="remember" id="remember" value="1"<?= ($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST' || !empty($_POST['remember']) ? ' checked' : '' ?>>
    <span>Aangemeld blijven (30 dagen)</span>
  </label>
  <button class="btn btn-block" type="submit">Aanmelden</button>
</form>
<div class="bio-login" id="bio-login" hidden>
  <div class="auth-or"><span>of</span></div>
  <button class="btn btn-outline btn-block btn-bio" type="button" id="bio-login-btn"><?= icon('fingerprint') ?>Aanmelden met vingerafdruk</button>
  <p class="error" id="bio-error" hidden></p>
</div>
<script>window.APP = { csrf: <?= json_encode(csrf_token()) ?> };</script>
<script src="/assets/vingerafdruk.js?v=<?= e(app_version()) ?>"></script>
<div class="auth-links">
  <a href="/?page=wachtwoord-vergeten">Wachtwoord vergeten?</a>
</div>
<?php auth_page_end(); ?>
