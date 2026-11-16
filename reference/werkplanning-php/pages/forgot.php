<?php
declare(strict_types=1);
require_once __DIR__ . '/../includes/layout.php';

$message = '';
$error = '';
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
    if (!csrf_check($_POST['csrf'] ?? null)) {
        $error = 'Beveiligingscontrole mislukt. Probeer opnieuw.';
    } else {
        $email = mb_strtolower(trim((string) ($_POST['email'] ?? '')));
        $user = db_one('SELECT id, email, full_name FROM users WHERE email = ? AND deactivated_at IS NULL', [$email]);
        if ($user) {
            $token = create_reset_token((string) $user['id']);
            $err = null;
            send_template_mail('auth_recovery', (string) $user['email'], (string) $user['full_name'], [
                'naam' => $user['full_name'],
                'bedrijf' => app_settings()['company_name'],
                'link' => base_url('/?page=wachtwoord-herstellen&token=' . $token),
            ], $err);
        }
        $message = 'Als dit adres bekend is, ontvang je zo een e-mail met een link.';
    }
}

auth_page_start('Wachtwoord vergeten');
?>
<h1 class="auth-title">Wachtwoord vergeten</h1>
<p class="auth-sub">Vul je e-mailadres in, dan sturen we je een link om een nieuw wachtwoord te kiezen.</p>
<?php if ($error !== ''): ?><p class="error"><?= e($error) ?></p><?php endif; ?>
<?php if ($message !== ''): ?><p class="notice"><?= e($message) ?></p><?php endif; ?>
<form method="post">
  <input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>">
  <div class="field">
    <label for="email">E-mailadres</label>
    <input id="email" name="email" type="email" autocomplete="email" required>
  </div>
  <button class="btn btn-block" type="submit">Link versturen</button>
</form>
<div class="auth-links"><a href="/?page=login">Terug naar aanmelden</a></div>
<?php auth_page_end(); ?>
