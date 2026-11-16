<?php
declare(strict_types=1);

/** Export van taken, losse taken en afwezigheden naar Excel of afdrukpagina. */

const EXPORT_STATUS = ['planned' => 'Gepland', 'in_progress' => 'Bezig', 'done' => 'Afgewerkt'];
const EXPORT_ABS_PART = ['full' => 'Hele dag', 'morning' => 'Voormiddag', 'afternoon' => 'Namiddag', 'custom' => 'Eigen uren'];
const EXPORT_ABS_STATUS = ['pending' => 'Aangevraagd', 'approved' => 'Goedgekeurd', 'rejected' => 'Geweigerd'];

/** Normaliseer de keuzes uit de query. Medewerkers mogen alleen zichzelf exporteren. */
function export_options(array $in, array $me, bool $planner): array
{
    $tz = app_timezone();
    $okDate = static fn($v) => is_string($v) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $v) ? $v : null;
    $from = $okDate($in['from'] ?? null) ?? (new DateTimeImmutable('monday this week', $tz))->format('Y-m-d');
    $to = $okDate($in['to'] ?? null) ?? (new DateTimeImmutable($from, $tz))->modify('+6 days')->format('Y-m-d');
    if ($to < $from) [$from, $to] = [$to, $from];
    $user = (string) ($in['user'] ?? '');
    if (!$planner) $user = (string) $me['id'];
    if ($user !== '' && !preg_match('/^[a-zA-Z0-9-]{1,36}$/', $user)) $user = '';
    $status = in_array($in['status'] ?? '', ['open', 'done'], true) ? $in['status'] : 'all';
    $parts = array_values(array_intersect(['tasks', 'todos', 'absences'], explode(',', (string) ($in['parts'] ?? 'tasks'))));
    if (!$parts) $parts = ['tasks'];
    return ['from' => $from, 'to' => $to, 'user' => $user, 'status' => $status, 'parts' => $parts];
}

/** Van/tot als UTC-grenzen (tot = einde van de laatste dag). */
function export_utc_range(array $o): array
{
    $tz = app_timezone();
    $utc = new DateTimeZone('UTC');
    $a = (new DateTimeImmutable($o['from'] . ' 00:00', $tz))->setTimezone($utc)->format('Y-m-d H:i:s');
    $b = (new DateTimeImmutable($o['to'] . ' 00:00', $tz))->modify('+1 day')->setTimezone($utc)->format('Y-m-d H:i:s');
    return [$a, $b];
}

function export_names(): array
{
    $n = [];
    foreach (db_all('SELECT id, full_name, email FROM users') as $u) $n[$u['id']] = $u['full_name'] ?: $u['email'];
    return $n;
}

function export_tasks(array $o, array $names): array
{
    [$a, $b] = export_utc_range($o);
    $sql = 'SELECT * FROM tasks WHERE starts_at >= ? AND starts_at < ?';
    $p = [$a, $b];
    if ($o['user'] !== '') { $sql .= ' AND ' . task_owned_sql(); $p[] = $o['user']; $p[] = $o['user']; }
    if ($o['status'] === 'open') $sql .= " AND status <> 'done'";
    if ($o['status'] === 'done') $sql .= " AND status = 'done'";
    $out = [];
    foreach (db_all($sql . ' ORDER BY starts_at', $p) as $t) {
        $s = utc_to_local((string) $t['starts_at']);
        $e = utc_to_local((string) $t['ends_at']);
        $all = task_is_all_day($t);
        $out[] = [
            'day' => $s ? $s->format('Y-m-d') : '',
            'Datum' => $s ? $s->format('d/m/Y') : '',
            'Start' => $all ? 'hele dag' : ($s ? $s->format('H:i') : ''),
            'Einde' => $all ? '' : ($e ? $e->format('H:i') : ''),
            'Titel' => (string) $t['title'],
            'Medewerker' => $t['assignee_id'] ? ($names[$t['assignee_id']] ?? '') : 'Niet toegewezen',
            'Adres' => (string) ($t['address'] ?? ''),
            'Status' => EXPORT_STATUS[$t['status']] ?? (string) $t['status'],
            'Omschrijving' => trim((string) $t['description']),
        ];
    }
    return $out;
}

function export_todos(array $o, array $names): array
{
    $sql = 'SELECT * FROM todo_items WHERE is_report = 0';
    $p = [];
    if ($o['user'] !== '') { $sql .= ' AND (assigned_to = ? OR assigned_to IS NULL)'; $p[] = $o['user']; }
    if ($o['status'] === 'open') $sql .= ' AND is_done = 0';
    if ($o['status'] === 'done') {
        [$a, $b] = export_utc_range($o);
        $sql .= ' AND is_done = 1 AND completed_at >= ? AND completed_at < ?';
        $p[] = $a; $p[] = $b;
    }
    $out = [];
    foreach (db_all($sql . ' ORDER BY is_done, position, created_at', $p) as $t) {
        $c = utc_to_local($t['completed_at'] ?? null);
        $out[] = [
            'Titel' => (string) $t['title'],
            'Voor' => $t['assigned_to'] ? ($names[$t['assigned_to']] ?? '') : 'Hele team',
            'Status' => $t['is_done'] ? 'Afgewerkt' : 'Open',
            'Afgewerkt op' => $c ? $c->format('d/m/Y H:i') : '',
            'Prioriteit' => !empty($t['is_priority']) ? 'Ja' : '',
            'Omschrijving' => trim((string) ($t['description'] ?? '')),
        ];
    }
    return $out;
}

function export_absences(array $o, array $names): array
{
    if (function_exists('ensure_absence_tables')) ensure_absence_tables();
    [$a, $b] = export_utc_range($o);
    $sql = 'SELECT * FROM absences WHERE starts_at < ? AND ends_at > ?';
    $p = [$b, $a];
    if ($o['user'] !== '') { $sql .= ' AND user_id = ?'; $p[] = $o['user']; }
    $out = [];
    foreach (db_all($sql . ' ORDER BY starts_at', $p) as $r) {
        $s = utc_to_local((string) $r['starts_at']);
        $e = utc_to_local((string) $r['ends_at']);
        $full = $r['part'] === 'full';
        if ($full && $e && $e->format('H:i') === '00:00') $e = $e->modify('-1 day');
        $out[] = [
            'Medewerker' => $names[$r['user_id']] ?? '',
            'Van' => $s ? $s->format($full ? 'd/m/Y' : 'd/m/Y H:i') : '',
            'Tot' => $e ? $e->format($full ? 'd/m/Y' : 'd/m/Y H:i') : '',
            'Soort' => EXPORT_ABS_PART[$r['part']] ?? (string) $r['part'],
            'Reden' => (string) ($r['reason'] ?? ''),
            'Status' => EXPORT_ABS_STATUS[$r['status']] ?? (string) $r['status'],
        ];
    }
    return $out;
}

/** Verzamel alle gekozen onderdelen: [titel => rijen]. */
function export_collect(array $o): array
{
    $names = export_names();
    $out = [];
    if (in_array('tasks', $o['parts'], true)) $out['Taken'] = export_tasks($o, $names);
    if (in_array('todos', $o['parts'], true)) $out["Losse taken"] = export_todos($o, $names);
    if (in_array('absences', $o['parts'], true)) $out['Afwezigheden'] = export_absences($o, $names);
    return $out;
}

function export_columns(string $sheet): array
{
    return match ($sheet) {
        'Taken' => ['Datum' => 12, 'Start' => 10, 'Einde' => 8, 'Titel' => 36, 'Medewerker' => 22, 'Adres' => 32, 'Status' => 12, 'Omschrijving' => 50],
        'Losse taken' => ['Titel' => 40, 'Voor' => 22, 'Status' => 12, 'Afgewerkt op' => 17, 'Prioriteit' => 10, 'Omschrijving' => 50],
        default => ['Medewerker' => 22, 'Van' => 17, 'Tot' => 17, 'Soort' => 12, 'Reden' => 36, 'Status' => 13],
    };
}

// ---------- Minimale XLSX-schrijver ----------

function xlsx_col(int $i): string
{
    $s = '';
    for ($i++; $i > 0; $i = intdiv($i - 1, 26)) $s = chr(65 + ($i - 1) % 26) . $s;
    return $s;
}

function xlsx_x(string $v): string
{
    $v = preg_replace('/[^\x09\x0A\x0D\x20-\x{D7FF}\x{E000}-\x{FFFD}]/u', '', $v) ?? '';
    return htmlspecialchars($v, ENT_XML1 | ENT_QUOTES, 'UTF-8');
}

function xlsx_sheet_xml(array $cols, array $rows): string
{
    $keys = array_keys($cols);
    $last = xlsx_col(count($keys) - 1) . (count($rows) + 1);
    $x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        . '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        . '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>';
    $i = 1;
    foreach ($cols as $w) { $x .= '<col min="' . $i . '" max="' . $i . '" width="' . $w . '" customWidth="1"/>'; $i++; }
    $x .= '</cols><sheetData><row r="1">';
    foreach ($keys as $c => $k) $x .= '<c r="' . xlsx_col($c) . '1" t="inlineStr" s="1"><is><t>' . xlsx_x($k) . '</t></is></c>';
    $x .= '</row>';
    foreach ($rows as $r => $row) {
        $n = $r + 2;
        $x .= '<row r="' . $n . '">';
        foreach ($keys as $c => $k) {
            $x .= '<c r="' . xlsx_col($c) . $n . '" t="inlineStr" s="2"><is><t xml:space="preserve">' . xlsx_x((string) ($row[$k] ?? '')) . '</t></is></c>';
        }
        $x .= '</row>';
    }
    $x .= '</sheetData><autoFilter ref="A1:' . $last . '"/></worksheet>';
    return $x;
}

/** Bouw een .xlsx-bestand en geef het pad terug. */
function xlsx_build(array $sheets): string
{
    $path = tempnam(sys_get_temp_dir(), 'wpx');
    $z = new ZipArchive();
    $z->open($path, ZipArchive::OVERWRITE);
    $n = count($sheets);
    $ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        . '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
        . '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        . '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>';
    $wb = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>';
    $rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';
    $names = '';
    $i = 1;
    foreach ($sheets as $title => $rows) {
        $cols = export_columns($title);
        $z->addFromString("xl/worksheets/sheet$i.xml", xlsx_sheet_xml($cols, $rows));
        $ct .= '<Override PartName="/xl/worksheets/sheet' . $i . '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
        $wb .= '<sheet name="' . xlsx_x($title) . '" sheetId="' . $i . '" r:id="rId' . $i . '"/>';
        $rels .= '<Relationship Id="rId' . $i . '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' . $i . '.xml"/>';
        $names .= '<definedName name="_xlnm._FilterDatabase" localSheetId="' . ($i - 1) . '" hidden="1">\'' . xlsx_x($title) . '\'!$A$1:$' . xlsx_col(count($cols) - 1) . '$' . (count($rows) + 1) . '</definedName>';
        $i++;
    }
    $wb .= '</sheets><definedNames>' . $names . '</definedNames></workbook>';
    $rels .= '<Relationship Id="rId' . ($n + 1) . '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
    $z->addFromString('[Content_Types].xml', $ct . '</Types>');
    $z->addFromString('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
    $z->addFromString('xl/workbook.xml', $wb);
    $z->addFromString('xl/_rels/workbook.xml.rels', $rels);
    $z->addFromString('xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        . '<fonts count="2"><font><sz val="10"/><name val="Arial"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font></fonts>'
        . '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF2F5D50"/></patternFill></fill></fills>'
        . '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs>'
        . '<cellXfs count="3"><xf fontId="0"/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf fontId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs></styleSheet>');
    $z->close();
    return $path;
}

// ---------- Afdrukpagina ----------

function export_print_html(array $o, array $data): string
{
    $set = app_settings();
    $company = (string) ($set['company_name'] ?? '');
    $fmt = static fn(string $d) => (new DateTimeImmutable($d))->format('d/m/Y');
    $dayName = static function (string $d): string {
        $days = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];
        $t = new DateTimeImmutable($d);
        return ucfirst($days[(int) $t->format('w')]) . ' ' . $t->format('d/m/Y');
    };
    $h = '<!doctype html><html lang="nl"><head><meta charset="utf-8"><title>Werkplanning ' . e($fmt($o['from'])) . ' – ' . e($fmt($o['to'])) . '</title><style>'
        . '@page{size:A4;margin:12mm}*{box-sizing:border-box}body{font:11px/1.4 Arial,sans-serif;color:#1f2933;margin:0;padding:16px}'
        . 'header{border-bottom:2px solid #2f5d50;margin-bottom:12px;padding-bottom:6px}h1{font-size:18px;margin:0}header p{margin:2px 0 0;color:#555}'
        . 'h2{font-size:14px;margin:18px 0 6px;color:#2f5d50}h3{font-size:12px;margin:12px 0 4px;background:#eef3f1;padding:4px 6px;-webkit-print-color-adjust:exact;print-color-adjust:exact}'
        . 'table{width:100%;border-collapse:collapse}td,th{padding:3px 6px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top}th{font-size:10px;color:#555}'
        . 'tr{break-inside:avoid}.muted{color:#777}.done{color:#888;text-decoration:line-through}.tbar{margin-bottom:12px}@media print{.tbar{display:none}}'
        . '</style></head><body><div class="tbar"><button onclick="window.print()">Afdrukken / opslaan als PDF</button></div><header><h1>Werkplanning' . ($company !== '' ? ' – ' . e($company) : '') . '</h1>'
        . '<p>' . e($fmt($o['from'])) . ' t/m ' . e($fmt($o['to'])) . '</p></header>';
    foreach ($data as $title => $rows) {
        $h .= '<h2>' . e($title) . ' (' . count($rows) . ')</h2>';
        if (!$rows) { $h .= '<p class="muted">Niets gevonden.</p>'; continue; }
        if ($title === 'Taken') {
            $byDay = [];
            foreach ($rows as $r) $byDay[$r['day']][] = $r;
            foreach ($byDay as $d => $list) {
                $h .= '<h3>' . e($dayName($d)) . '</h3><table><tr><th style="width:80px">Tijd</th><th>Taak</th><th style="width:130px">Medewerker</th><th style="width:70px">Status</th></tr>';
                foreach ($list as $r) {
                    $time = $r['Start'] === 'hele dag' ? 'hele dag' : $r['Start'] . '–' . $r['Einde'];
                    $cls = $r['Status'] === 'Afgewerkt' ? ' class="done"' : '';
                    $h .= '<tr><td>' . e($time) . '</td><td' . $cls . '><b>' . e($r['Titel']) . '</b>'
                        . ($r['Adres'] !== '' ? '<br><span class="muted">' . e($r['Adres']) . '</span>' : '') . '</td><td>' . e($r['Medewerker']) . '</td><td>' . e($r['Status']) . '</td></tr>';
                }
                $h .= '</table>';
            }
            continue;
        }
        $cols = array_keys(export_columns($title));
        $cols = array_values(array_diff($cols, ['Omschrijving']));
        $h .= '<table><tr>';
        foreach ($cols as $c) $h .= '<th>' . e($c) . '</th>';
        $h .= '</tr>';
        foreach ($rows as $r) {
            $h .= '<tr>';
            foreach ($cols as $c) $h .= '<td>' . e((string) $r[$c]) . '</td>';
            $h .= '</tr>';
        }
        $h .= '</table>';
    }
    return $h . '<script>window.addEventListener("load",function(){setTimeout(function(){window.print()},300)})</script></body></html>';
}
