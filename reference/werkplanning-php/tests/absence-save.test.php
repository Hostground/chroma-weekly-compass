<?php
declare(strict_types=1);

// Run: php tests/absence-save.test.php — opslaan van afwezigheid zonder goedkeuring (1.10.27/1.10.28).
// SQLite voert de echte queries uit; alleen MySQL-DDL wordt overgeslagen.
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
$pdo->sqliteCreateFunction('UTC_TIMESTAMP', static fn() => gmdate('Y-m-d H:i:s'), 0);
function db(): PDO { return $GLOBALS['pdo']; }
function db_run(string $sql, array $params = []): void
{
    if (str_starts_with(ltrim($sql), 'CREATE TABLE') || str_starts_with(ltrim($sql), 'ALTER TABLE')) return;
    $stmt = db()->prepare($sql); $stmt->execute($params);
}
function db_one(string $sql, array $params = []): ?array { $s = db()->prepare($sql); $s->execute($params); return $s->fetch() ?: null; }
function db_all(string $sql, array $params = []): array { $s = db()->prepare($sql); $s->execute($params); return $s->fetchAll(); }
function ensure_assignee_tables(): void {}
function uuid(): string { return bin2hex(random_bytes(8)); }
require __DIR__ . '/../includes/absences.php';
require __DIR__ . '/../includes/absence-mail.php';

$pdo->exec("CREATE TABLE absences (id TEXT PRIMARY KEY, user_id TEXT, starts_at TEXT, ends_at TEXT, part TEXT, reason TEXT, status TEXT, created_by TEXT, decided_by TEXT, decided_at TEXT)");
$pdo->exec("CREATE TABLE app_migrations (id TEXT PRIMARY KEY, applied_at TEXT DEFAULT CURRENT_TIMESTAMP)");
$pdo->exec("CREATE TABLE tasks (id TEXT PRIMARY KEY, title TEXT, status TEXT, starts_at TEXT, ends_at TEXT, assignee_id TEXT)");
$pdo->exec("CREATE TABLE task_assignees (task_id TEXT, user_id TEXT)");
$pdo->exec("CREATE TABLE absence_queue (id TEXT PRIMARY KEY, absence_id TEXT UNIQUE, submitted_by TEXT, action TEXT, send_after TEXT)");

$fail = 0;
function check(string $name, bool $ok): void { global $fail; echo ($ok ? 'ok   ' : 'FAIL ') . $name . "\n"; if (!$ok) $fail++; }

check('afwezigheid vraagt geen goedkeuring meer', absence_requires_approval() === false);

db_run("INSERT INTO absences (id, user_id, starts_at, ends_at, part, status) VALUES ('old', 'u1', '2026-12-01 00:00:00', '2026-12-02 00:00:00', 'full', 'pending')");
db_run("INSERT INTO absences (id, user_id, starts_at, ends_at, part, status) VALUES ('rej', 'u1', '2026-12-05 00:00:00', '2026-12-06 00:00:00', 'full', 'rejected')");
absence_approve_pending_once();
check('oude aanvraag in afwachting wordt definitief', db_one("SELECT status FROM absences WHERE id='old'")['status'] === 'approved');
check('afgewezen afwezigheid blijft afgewezen', db_one("SELECT status FROM absences WHERE id='rej'")['status'] === 'rejected');
check('omzetting is geregistreerd', db_one("SELECT id FROM app_migrations WHERE id='1.10.27-absence-no-approval'") !== null);

db_run("INSERT INTO absences (id, user_id, starts_at, ends_at, part, status) VALUES ('later', 'u1', '2026-12-10 00:00:00', '2026-12-11 00:00:00', 'full', 'pending')");
absence_approve_pending_once();
check('omzetting draait maar één keer (latere gegevens onaangeroerd)', db_one("SELECT status FROM absences WHERE id='later'")['status'] === 'pending');

db_run("INSERT INTO tasks VALUES ('t1', 'Maaien', 'todo', '2026-12-01 08:00:00', '2026-12-01 12:00:00', 'u1')");
db_run("INSERT INTO tasks VALUES ('t2', 'Snoeien', 'todo', '2026-12-01 13:00:00', '2026-12-01 16:00:00', 'u9')");
db_run("INSERT INTO task_assignees VALUES ('t2', 'u1')");
db_run("INSERT INTO tasks VALUES ('t3', 'Klaar', 'done', '2026-12-01 08:00:00', '2026-12-01 09:00:00', 'u1')");
db_run("INSERT INTO tasks VALUES ('t4', 'Andere dag', 'todo', '2026-12-03 08:00:00', '2026-12-03 09:00:00', 'u1')");
$cl = absence_task_clashes('u1', '2026-12-01 00:00:00', '2026-12-02 00:00:00');
check('overlap: eigen taak en taak als mede-uitvoerder', array_column($cl, 'id') === ['t1', 't2']);
check('overlap geeft eindtijd mee voor de e-mail', ($cl[0]['ends_at'] ?? '') === '2026-12-01 12:00:00');

absence_queue_add('a1', 'p1', 'create');
absence_queue_add('a2', 'p1', 'create');
absence_queue_add('a1', 'p1', 'update');
$q = db_all("SELECT absence_id, action, send_after FROM absence_queue ORDER BY absence_id");
check('elke afwezigheid staat één keer in de wachtrij', array_column($q, 'absence_id') === ['a1', 'a2']);
check('laatste actie telt', $q[0]['action'] === 'update');
check('hele bundel van dezelfde indiener vertrekt samen', $q[0]['send_after'] === $q[1]['send_after']);

echo $fail ? "\n$fail test(s) failed\n" : "\nall passed\n";
exit($fail ? 1 : 0);
