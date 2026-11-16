# Better export options on the planning page (v1.8.74)

## What you get
- The download button on the planning page opens an **"Exporteren"** window instead of downloading a CSV straight away.
- In that window you choose:
  - **Periode**: from–to dates, with quick buttons for "Deze week", "Volgende week" and "Deze maand".
  - **Medewerker**: everyone, or one person. Employees only see themselves.
  - **Status**: all, open or done.
  - **Inhoud**: checkboxes for Taken, Todo's and Afwezigheden.
  - **Formaat**: Excel or PDF/afdrukken.
- **Excel**: one file with a separate sheet for each content type you picked:
  - Taken: date, start, end, title, employee, address, status, description
  - Todo's
  - Afwezigheden
  
  Each sheet has bold headings, a frozen top row, filters and readable column widths.
- **PDF/afdrukken**: a clean print page grouped by day, with the company name and the period at the top. The print window opens straight away, and there you choose "Opslaan als PDF".

## Technical details
- `pages/planning.php`: the button opens a dialog. The dialog logic lives in the new file `assets/export.js`.
- `includes/export.php`:
  - one query function per content type, with the same permissions as the existing task, todo and absence lists (employees can only export their own data);
  - a small XLSX writer built on `ZipArchive` (sheet XML, styles, autofilter, freeze pane), so no extra library is needed.
- `export.php` (requires login): `?format=xlsx|print&from&to&user&status&parts=tasks,todos,absences`.
  - xlsx returns `werkplanning-<from>-<to>.xlsx` with `Content-Disposition: attachment`.
  - print returns an HTML page with a print stylesheet and calls `window.print()` automatically.
- Tasks with no set time show "hele dag" instead of a time.
- The old CSV export is removed.
- `version.php` becomes 1.8.74, delivered as `werkplanning-v1.8.74.zip`.
