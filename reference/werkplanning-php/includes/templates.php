<?php
/* Snelle invoer: onthouden taaktitels en omschrijvingen, beheerbaar door de beheerder. */

function ensure_task_template_table(): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    db_run("CREATE TABLE IF NOT EXISTS task_templates (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(255) NOT NULL,
        title_key VARCHAR(191) NOT NULL,
        description TEXT NULL,
        pinned TINYINT(1) NOT NULL DEFAULT 0,
        hidden TINYINT(1) NOT NULL DEFAULT 0,
        manual TINYINT(1) NOT NULL DEFAULT 0,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uniq_title_key (title_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
}

function template_key(string $title): string
{
    return mb_substr(mb_strtolower(trim(preg_replace('/\s+/u', ' ', $title))), 0, 191);
}

/** Alle voorstellen: eigen rijen + takengeschiedenis. */
function task_templates_all(): array
{
    ensure_task_template_table();
    $items = [];
    $hist = db_all('SELECT title, description, created_at FROM tasks ORDER BY created_at DESC LIMIT 2000');
    foreach ($hist as $r) {
        $k = template_key((string) $r['title']);
        if ($k === '') continue;
        if (!isset($items[$k])) {
            $items[$k] = ['id' => null, 'key' => $k, 'title' => (string) $r['title'], 'description' => (string) $r['description'],
                'pinned' => false, 'hidden' => false, 'manual' => false, 'uses' => 0, 'lastUsed' => $r['created_at']];
        }
        $items[$k]['uses']++;
    }
    foreach (db_all('SELECT * FROM task_templates') as $t) {
        $k = $t['title_key'];
        $base = $items[$k] ?? ['uses' => 0, 'lastUsed' => null];
        $items[$k] = ['id' => (int) $t['id'], 'key' => $k, 'title' => (string) $t['title'], 'description' => (string) ($t['description'] ?? ''),
            'pinned' => (bool) $t['pinned'], 'hidden' => (bool) $t['hidden'], 'manual' => (bool) $t['manual'],
            'uses' => $base['uses'], 'lastUsed' => $base['lastUsed'] ?? $t['updated_at']];
    }
    $list = array_values($items);
    usort($list, function ($a, $b) {
        if ($a['pinned'] !== $b['pinned']) return $a['pinned'] ? -1 : 1;
        return strcmp((string) $b['lastUsed'], (string) $a['lastUsed']);
    });
    return $list;
}

/** Rij aanmaken of bijwerken op basis van key. */
function task_template_upsert(string $key, array $fields): void
{
    ensure_task_template_table();
    $row = db_one('SELECT * FROM task_templates WHERE title_key = ?', [$key]);
    if ($row) {
        $sets = [];
        $vals = [];
        foreach ($fields as $c => $v) { $sets[] = "`$c` = ?"; $vals[] = $v; }
        $vals[] = $key;
        db_run('UPDATE task_templates SET ' . implode(', ', $sets) . ' WHERE title_key = ?', $vals);
    } else {
        $fields += ['title' => $key, 'description' => '', 'pinned' => 0, 'hidden' => 0, 'manual' => 0];
        $fields['title_key'] = $key;
        $cols = array_keys($fields);
        db_run('INSERT INTO task_templates (`' . implode('`,`', $cols) . '`) VALUES (' . implode(',', array_fill(0, count($cols), '?')) . ')', array_values($fields));
    }
}
