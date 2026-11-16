<?php
declare(strict_types=1);
require_once __DIR__ . '/../includes/layout.php';

require_admin(false);
ensure_feedback_tables();

layout_header('Meldingen', 'instellingen', '', 'Gemelde problemen & ideeën');
?>
<div class="fb-admin">
  <div class="card fb-mailbox"><div class="card-body">
    <label for="fb-email">E-mailadres dat elke nieuwe melding ontvangt</label>
    <div class="row" style="gap:.5rem;margin-top:.35rem">
      <input id="fb-email" type="email" placeholder="beheer@bedrijf.be" style="flex:1;min-width:12rem">
      <button type="button" class="btn btn-sm" id="fb-email-save">Opslaan</button>
    </div>
    <p class="muted" style="font-size:.8rem;margin-top:.35rem">Leeg laten = geen e-mail. Beheerders krijgen altijd een melding bij het belletje.</p>
  </div></div>

  <div class="tabs fb-filter" role="tablist">
    <button class="tab is-active" data-fb-filter="open">Open</button>
    <button class="tab" data-fb-filter="new">Nieuw</button>
    <button class="tab" data-fb-filter="busy">Bezig</button>
    <button class="tab" data-fb-filter="solved">Opgelost</button>
    <button class="tab" data-fb-filter="rejected">Afgewezen</button>
    <button class="tab" data-fb-filter="all">Alles</button>
  </div>
  <div id="fb-list" class="stack"><p class="muted">Laden…</p></div>
</div>
<?php
layout_footer(['meldingen.js']);
