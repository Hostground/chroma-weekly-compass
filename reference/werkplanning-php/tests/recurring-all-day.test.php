<?php
declare(strict_types=1);

// Run: php tests/recurring-all-day.test.php
// SQLite executes the real generation/repair queries; only MySQL DDL is skipped.
class TestDatabase extends PDO
{
    public function prepare(string $query, array $options = []): PDOStatement|false
    {
        return parent::prepare(str_replace('INSERT IGNORE', 'INSERT OR IGNORE', $query), $options);
    }
}
$pdo = new TestDatabase('sqlite::memory:');
$pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
$pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
function db(): PDO { return $GLOBALS['pdo']; }
function db_run(string $sql, array $params = []): void
{
    if (str_starts_with($sql, 'CREATE TABLE') || str_starts_with($sql, 'ALTER TABLE')) return;
    $stmt = db()->prepare($sql);
    $stmt->execute($params);
}
function db_one(string $sql, array $params = []): ?array
{
    if (str_starts_with($sql, 'SHOW COLUMNS')) return ['Field' => 'existing'];
    $stmt = db()->prepare($sql); $stmt->execute($params);
    return $stmt->fetch() ?: null;
}
function db_all(string $sql, array $params = []): array
{
    $stmt = db()->prepare($sql); $stmt->execute($params); return $stmt->fetchAll();
}
function app_settings(): array { return $GLOBALS['settings']; }
function ensure_assignee_tables(): void {}
function recurring_assignee_ids(array $r): array { return []; }
function check(bool $condition, string $message): void
{
    if (!$condition) throw new RuntimeException($message);
    echo "PASS: $message\n";
}
require __DIR__ . '/../includes/helpers.php';
require __DIR__ . '/../includes/recurring.php';
$GLOBALS['settings'] = ['timezone' => 'Europe/Brussels', 'day_start_hour' => 7, 'day_end_hour' => 19];
$pdo->exec('CREATE TABLE app_migrations (id TEXT PRIMARY KEY);
 CREATE TABLE recurring_tasks (id TEXT PRIMARY KEY, title TEXT, description TEXT, start_date TEXT, start_time TEXT, duration_minutes INTEGER, interval_count INTEGER, interval_unit TEXT, weekdays TEXT, active_months TEXT, all_day INTEGER, status TEXT, address TEXT, latitude REAL, longitude REAL, assignee_id TEXT, created_by TEXT, notify INTEGER, requires_confirmation INTEGER);
 CREATE TABLE recurring_task_occurrences (id TEXT PRIMARY KEY, recurring_task_id TEXT, occurs_on TEXT, task_id TEXT, todo_id TEXT);
 CREATE TABLE tasks (id TEXT PRIMARY KEY, title TEXT, description TEXT, starts_at TEXT, ends_at TEXT, all_day INTEGER DEFAULT 0, status TEXT, address TEXT, latitude REAL, longitude REAL, assignee_id TEXT, created_by TEXT, category TEXT, confirmed_at TEXT, requires_confirmation INTEGER DEFAULT 1);');
foreach (['2026-11-01' => '06:00', '2026-07-01' => '05:00'] as $date => $utcHour) {
    $start = local_to_utc("$date 07:00");
    $end = local_to_utc("$date 19:00");
    check(substr($start, 11, 5) === $utcHour && utc_to_local($end)?->format('Y-m-d H:i') === "$date 19:00", "Daggrenzen blijven lokaal 07:00–19:00 op $date");
}
$today = (new DateTimeImmutable('today', app_timezone()))->format('Y-m-d');
foreach (['untimed' => 1, 'timed' => 0] as $id => $allDay) {
    db_run('INSERT INTO recurring_tasks (id,title,description,start_date,start_time,duration_minutes,interval_count,interval_unit,all_day,status,notify,requires_confirmation) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', [$id,$id,'',$today,'08:30',60,1,'day',$allDay,'active',0,1]);
}
foreach (['legacy' => ['untimed','planned'], 'completed' => ['untimed','done'], 'fixed' => ['timed','planned']] as $id => [$rule,$status]) {
    db_run('INSERT INTO tasks (id,starts_at,ends_at,status) VALUES (?,?,?,?)', [$id,'2026-11-01 00:00:00','2026-11-01 23:00:00',$status]);
    db_run('INSERT INTO recurring_task_occurrences (id,recurring_task_id,occurs_on,task_id) VALUES (?,?,?,?)', [$id,$rule,'2026-11-01',$id]);
}
ensure_recurring_tables();
$legacy = db_one("SELECT * FROM tasks WHERE id = 'legacy'");
check((int) $legacy['all_day'] === 1 && $legacy['starts_at'] === '2026-11-01 06:00:00' && $legacy['ends_at'] === '2026-11-01 18:00:00', 'Bestaande 01:00–00:00-taak zonder vast uur wordt hersteld op haar oorspronkelijke dag');
check((int) db_one("SELECT * FROM tasks WHERE id = 'completed'")['all_day'] === 0, 'Afgeronde taken blijven ongewijzigd');
check((int) db_one("SELECT * FROM tasks WHERE id = 'fixed'")['all_day'] === 0, 'Bestaande taken met vast uur blijven ongewijzigd');
db_run("UPDATE tasks SET all_day = 0 WHERE id = 'legacy'");
recurring_repair_all_day_tasks();
check((int) db_one("SELECT * FROM tasks WHERE id = 'legacy'")['all_day'] === 0, 'Eenmalig herstel overschrijft latere handmatige wijzigingen niet');
check(recurring_generate() > 0, 'Terugkerende regels genereren nieuwe taken');
$generated = db_all("SELECT t.*, o.occurs_on, o.recurring_task_id FROM tasks t JOIN recurring_task_occurrences o ON o.task_id = t.id WHERE t.id NOT IN ('legacy','completed','fixed')");
$untimed = array_values(array_filter($generated, fn($t) => $t['recurring_task_id'] === 'untimed'));
$timed = array_values(array_filter($generated, fn($t) => $t['recurring_task_id'] === 'timed'));
check(count($untimed) > 0 && count(array_filter($untimed, fn($t) => (int) $t['all_day'] === 1 && task_is_all_day($t))) === count($untimed), 'Geen vast uur wordt expliciet als all_day=1 opgeslagen');
check(count($timed) > 0 && count(array_filter($timed, fn($t) => (int) $t['all_day'] === 0 && !task_is_all_day($t) && utc_to_local($t['starts_at'])?->format('H:i') === '08:30' && utc_to_local($t['ends_at'])?->format('H:i') === '09:30')) === count($timed), 'Vast uur 08:30 en duur 60 minuten blijven behouden');
$GLOBALS['settings']['day_start_hour'] = 9;
$GLOBALS['settings']['day_end_hour'] = 17;
check(task_is_all_day($untimed[0]), 'Een gewijzigde werkdaginstelling maakt een taak zonder vast uur niet opnieuw tijdgebonden');