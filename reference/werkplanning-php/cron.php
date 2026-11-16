<?php
declare(strict_types=1);

/*
 * Verstuurt de gebundelde taakmeldingen.
 *
 * Laat dit elke 5 à 10 minuten lopen:
 *   - via de server:   php /pad/naar/cron.php
 *   - of via een URL:  https://jouwdomein.be/cron.php?key=JOUW_CRON_SLEUTEL
 *     (zet daarvoor 'cron_key' in config.php)
 */

require __DIR__ . '/includes/bootstrap.php';

$isCli = PHP_SAPI === 'cli';

if (!$isCli) {
    $expected = (string) config('cron_key', '');
    $given = (string) ($_GET['key'] ?? '');
    if ($expected === '' || !hash_equals($expected, $given)) {
        http_response_code(403);
        exit('Geen toegang.');
    }
    header('Content-Type: text/plain; charset=utf-8');
}

if (!db_installed()) {
    exit("De database is nog niet geïnstalleerd.\n");
}

$report = digest_process_due();
$confirmMails = confirm_digest_process_due();
$tgGroup = function_exists('telegram_group_process_due') ? telegram_group_process_due() : 0;
ensure_report_tables();
$cleaned = todo_cleanup_expired();
$recurring = recurring_generate();
$weekly = weekly_process_due();
$monthly = monthly_process_due();
try { $absQueue = absence_queue_process_due(); } catch (Throwable $e) { $absQueue = 0; }
try { $absWeekly = absence_weekly_process_due(); } catch (Throwable $e) { $absWeekly = 0; }
try {
    $autoBackup = backup_auto_daily();
} catch (Throwable $e) {
    $autoBackup = 'mislukt: ' . $e->getMessage();
}
echo 'Automatische back-up: ' . ($autoBackup ?? 'vandaag al gemaakt') . "\n";

try { $purged = delivery_auto_purge(); } catch (Throwable $e) { $purged = 0; }
echo 'Oude verzonden berichten opgeruimd: ' . $purged . "\n";
try { echo 'Oude activiteit opgeruimd: ' . activity_auto_purge() . "\n"; } catch (Throwable $e) {}
try { echo 'Prullenbak media geleegd: ' . media_trash_auto_purge() . "\n"; } catch (Throwable $e) {}

echo 'Medewerkers bericht: ' . $report['users'] . "\n";
echo 'Taken gemeld: ' . $report['tasks'] . "\n";
echo "E-mails verstuurd: " . $report['emails'] . "\n";
echo 'Pushmeldingen verstuurd: ' . $report['pushes'] . "\n";
echo 'Bevestigingsmails verstuurd: ' . $confirmMails . "\n";
echo 'Overgeslagen: ' . $report['skipped'] . "\n";
echo 'Afgeronde losse taken opgeruimd: ' . $cleaned . "\n";
echo 'Terugkerende taken aangemaakt: ' . $recurring . "\n";
echo 'Weekplanning-mails verstuurd: ' . $weekly . "\n";
echo 'Maandoverzicht verstuurd: ' . $monthly['sent'] . ', herinneringen: ' . $monthly['reminded'] . "\n";
echo 'Afwezigheidsmails verstuurd: ' . $absQueue . "\n";
echo 'Afwezigheidsoverzicht (30 dagen) verstuurd: ' . $absWeekly . "\n";
