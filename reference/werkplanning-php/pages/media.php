<?php
declare(strict_types=1);
require_once __DIR__ . '/../includes/layout.php';

require_admin(false);
ensure_media_trash();

layout_header('Media', 'instellingen', '<a class="btn btn-ghost btn-icon" href="/?page=instellingen" aria-label="Terug">' . icon('arrow-left') . '</a>', 'Mediabibliotheek');
?>
<div class="media-page">
  <div class="media-stats" id="media-stats"></div>
  <div class="card"><div class="card-body act-filters">
    <input type="search" id="media-q" placeholder="Zoeken op naam of taak…">
    <select id="media-source"><option value="">Alle soorten</option></select>
    <label class="act-date">Van <input type="date" id="media-from"></label>
    <label class="act-date">Tot <input type="date" id="media-to"></label>
    <label class="media-check"><input type="checkbox" id="media-orphan"> Niet meer gekoppeld</label>
  </div></div>
  <div class="row media-bar">
    <label class="media-check"><input type="checkbox" id="media-all"> Alles</label>
    <span class="muted" id="media-sel"></span>
    <span class="spacer"></span>
    <button type="button" class="btn btn-sm btn-outline" id="media-zip" disabled><?= icon('download') ?>Zip</button>
    <button type="button" class="btn btn-sm btn-outline" id="media-restore" disabled hidden>Terugzetten</button>
    <button type="button" class="btn btn-sm btn-danger" id="media-del" disabled><?= icon('trash') ?>Verwijderen</button>
    <button type="button" class="btn btn-sm" id="media-purge">Opruimen…</button>
  </div>
  <div id="media-grid" class="media-grid"><p class="muted">Laden…</p></div>
  <div class="row act-pager" id="media-pager"></div>
  <div class="card act-retention"><div class="card-body row" style="gap:.5rem;flex-wrap:wrap">
    <label for="trash-days">Prullenbak bewaren</label>
    <input type="number" id="trash-days" min="0" max="3650" style="width:6rem"> <span class="muted">dagen (0 = nooit leegmaken)</span>
    <button type="button" class="btn btn-sm btn-outline" id="trash-days-save">Opslaan</button>
  </div></div>
</div>
<?php
layout_footer(['media.js']);
