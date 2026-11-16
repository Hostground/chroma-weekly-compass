<?php
declare(strict_types=1);
require_once __DIR__ . '/../includes/layout.php';

require_permission('avant', false);

layout_header('Avant 530', 'avant', '', 'Avant 530');
?>
<div class="avant-page avx">
<div class="avx-head">
  <div>
    <span class="avx-status" id="avx-status" data-state="ok"><i></i><span>Klaar</span></span>
  </div>
  <?php if (is_admin()): ?>
  <div class="avx-menu">
    <button type="button" class="btn btn-ghost btn-icon" id="avx-menu-btn" aria-label="Meer opties" aria-expanded="false">⋯</button>
    <div class="avx-menu-pop" id="avx-menu-pop" hidden>
      <button type="button" id="avant-ai-btn">AI-sleutel instellen</button>
    </div>
  </div>
  <?php endif; ?>
</div>

<div id="avant-alert" class="avant-alert hidden" role="alert"></div>

<section class="card avx-hero" id="avx-hero" data-mower="off" data-running="0"><div class="avx-hero-body">
  <div class="avx-machine" aria-hidden="true">
    <img src="assets/avant-530.png" alt="Avant 530" class="avx-photo avx-photo-base" loading="lazy">
    <img src="assets/avant-klepelmaaier.png" alt="Avant met klepelmaaier" class="avx-photo avx-photo-mower" loading="lazy">
  </div>
  <div class="avx-meter">
    <p class="avx-label">Urenteller</p>
    <div class="avx-hours-row"><p class="avx-hours" id="avant-hours">—</p><button type="button" class="avx-correct" id="avant-correct-btn" aria-label="Stand invoeren" title="Stand invoeren">✎</button></div>
    <p class="muted" id="avant-week">&nbsp;</p>
    <p class="avx-mower-note" id="avx-mower-note">Alleen Avant</p>
  </div>
</div></section>

<div class="avx-cards">
  <section class="card avx-card" id="avx-card-avant"><div class="card-body">
    <div class="avx-card-head"><strong>Avant</strong><span class="muted">onderhoud</span></div>
    <div class="avx-card-main">
      <div class="avant-ring" id="avant-ring" style="--p:0"><div class="avant-ring-inner"><strong id="avant-remaining">—</strong><span>tot onderhoud</span></div></div>
      <dl class="avx-facts" id="avant-next"></dl>
    </div>
    <button type="button" class="btn btn-outline btn-sm avx-card-btn" id="avant-service-btn">Onderhoud uitgevoerd</button>
  </div></section>
  <div id="avant-attachments" class="avx-att-wrap"></div>
</div>

<section class="card avx-control" id="avx-control"><div class="avx-control-body">
  <div class="avx-control-mid">
    <div class="avant-timer avx-timer" id="avant-timer">00:00:00</div>
    <p class="muted avx-info" id="avant-session-info">Geen sessie actief.</p>
  </div>
  <div class="avx-split">
    <label class="avx-att-chip" id="avant-att-switch" hidden><input type="checkbox" id="avant-att-on"><span class="avx-att-box" aria-hidden="true"></span><span class="avx-att-txt">Maaier</span></label>
    <button type="button" class="btn avant-start avx-go" id="avant-toggle"><span class="avx-go-ico">▶</span><span class="avx-go-txt">Start</span></button>
  </div>
</div></section>

<section class="card avx-logcard"><div class="card-body">
  <div id="avant-log" class="avant-log"></div>
</div></section>
</div>
<?php layout_footer(['avant.js']); ?>
