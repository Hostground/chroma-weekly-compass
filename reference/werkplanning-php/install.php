<?php
declare(strict_types=1);

require __DIR__ . '/includes/bootstrap.php';
require_once __DIR__ . '/includes/layout.php';
start_session();

$installed = db_installed();
if ($installed && db_one('SELECT id FROM users LIMIT 1')) {
    redirect('/?page=login');
}

$error = '';
$step = $installed ? 'admin' : 'schema';

if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
    if (!csrf_check($_POST['csrf'] ?? null)) {
        $error = 'Beveiligingscontrole mislukt. Probeer opnieuw.';
    } elseif (($_POST['action'] ?? '') === 'schema') {
        try {
            $sql = file_get_contents(__DIR__ . '/schema.sql');
            if ($sql === false) {
                throw new RuntimeException('schema.sql kon niet gelezen worden.');
            }
            db()->exec($sql);
            $installed = db_installed();
            $step = $installed ? 'admin' : 'schema';
            if (!$installed) {
                $error = 'De tabellen zijn niet aangemaakt. Controleer de rechten van de databasegebruiker.';
            }
        } catch (Throwable $ex) {
            $error = 'Aanmaken van de tabellen mislukte: ' . $ex->getMessage();
        }
    } elseif (($_POST['action'] ?? '') === 'admin') {
        $name = trim((string) ($_POST['full_name'] ?? ''));
        $email = mb_strtolower(trim((string) ($_POST['email'] ?? '')));
        $password = (string) ($_POST['password'] ?? '');
        if ($name === '' || !filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($password) < 8) {
            $error = 'Vul een naam, een geldig e-mailadres en een wachtwoord van minstens 8 tekens in.';
            $step = 'admin';
        } else {
            create_user($email, $password, $name, 'admin');
            redirect('/?page=login');
        }
    }
}

auth_page_start('Installatie');
?>
<h1 class="auth-title">Installatie</h1>
<?php if ($error !== ''): ?><p class="error"><?= e($error) ?></p><?php endif; ?>

<?php if ($step === 'schema'): ?>
  <p class="auth-sub">Stap 1 van 2: de tabellen in de database aanmaken.</p>
  <form method="post">
    <input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>">
    <input type="hidden" name="action" value="schema">
    <button class="btn btn-block" type="submit">Database klaarzetten</button>
  </form>
<?php else: ?>
  <p class="auth-sub">Stap 2 van 2: maak het eerste beheerdersaccount aan.</p>
  <form method="post">
    <input type="hidden" name="csrf" value="<?= e(csrf_token()) ?>">
    <input type="hidden" name="action" value="admin">
    <div class="field"><label for="full_name">Naam</label><input id="full_name" name="full_name" type="text" required></div>
    <div class="field"><label for="email">E-mailadres</label><input id="email" name="email" type="email" required></div>
    <div class="field"><label for="password">Wachtwoord</label><input id="password" name="password" type="password" autocomplete="new-password" required></div>
    <button class="btn btn-block" type="submit">Beheerder aanmaken</button>
  </form>
<?php endif; ?>
<p class="muted" style="margin-top:1rem">Verwijder install.php zodra de installatie klaar is.</p>
<?php auth_page_end(); ?>
