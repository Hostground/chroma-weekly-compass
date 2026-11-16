<?php
declare(strict_types=1);
require_once __DIR__ . '/../includes/layout.php';
require_once __DIR__ . '/../includes/devices.php';

require_admin(false);
$settings = app_settings();
$templates = email_templates();
$tg = telegram_settings();
$tgGroup = telegram_group_config();
$tgUsers = db_all('SELECT id, full_name, telegram_chat_id FROM users WHERE deactivated_at IS NULL ORDER BY full_name');

layout_header('Instellingen', 'instellingen', '', 'Instellingen');
?>
<div class="tabs" role="tablist">
  <button class="tab is-active" data-panel="gebruikers" role="tab">Gebruikers</button>
  <button class="tab" data-panel="bedrijf" role="tab">Bedrijf</button>
  <button class="tab" data-panel="koppelingen" role="tab">Koppelingen</button>
  <button class="tab" data-panel="email" role="tab">E-mails</button>
  <button class="tab" data-panel="snelinvoer" role="tab">Snelle invoer</button>
  <button class="tab" data-panel="berichten" role="tab">Berichten</button>
  <button class="tab" data-panel="update" role="tab">Bijwerken</button>
  <button class="tab" data-panel="backup" role="tab">Back-up</button>
  <a class="tab" href="/?page=meldingen">Meldingen</a>
  <a class="tab" href="/?page=activiteit">Activiteit</a>
  <a class="tab" href="/?page=media">Media</a>
</div>

<section id="panel-gebruikers" class="panel">
  <div class="row" style="margin-bottom:1rem">
    <h2 class="section-title" style="margin:0">Gebruikers</h2>
    <button class="btn btn-sm spacer" id="add-user"><?= icon('plus') ?>Gebruiker toevoegen</button>
  </div>
  <div class="card"><div class="table-wrap">
    <table>
      <thead><tr><th>Naam</th><th>E-mail</th><th>Rol</th><th>Status</th><th></th></tr></thead>
      <tbody id="users-body"><tr><td colspan="5" class="muted">Laden…</td></tr></tbody>
    </table>
  </div></div>
</section>

<section id="panel-bedrijf" class="panel hidden">
  <form id="settings-form" class="card"><div class="card-body">
    <div class="field-row">
      <div class="field"><label for="company_name">Bedrijfsnaam</label><input id="company_name" type="text" value="<?= e($settings['company_name']) ?>"></div>
      <div class="field"><label for="logo_url">Logo (link)</label><input id="logo_url" type="url" value="<?= e($settings['logo_url'] ?? '') ?>" placeholder="https://…"></div>
    </div>
    <div class="field-row">
      <div class="field"><label for="day_start_hour">Dag begint om</label><input id="day_start_hour" type="number" min="0" max="23" value="<?= (int) $settings['day_start_hour'] ?>"></div>
      <div class="field"><label for="day_end_hour">Dag eindigt om</label><input id="day_end_hour" type="number" min="1" max="24" value="<?= (int) $settings['day_end_hour'] ?>"></div>
    </div>
    <div class="field-row">
      <div class="field"><label for="default_task_duration_minutes">Standaardduur van een taak (minuten)</label><input id="default_task_duration_minutes" type="number" min="15" max="1440" step="15" value="<?= (int) $settings['default_task_duration_minutes'] ?>"></div>
      <div class="field"><label for="timezone">Tijdzone</label><input id="timezone" type="text" value="<?= e($settings['timezone']) ?>"></div>
    </div>
    <div class="field-row">
      <div class="field"><label for="sender_name">Afzendernaam voor e-mails</label><input id="sender_name" type="text" value="<?= e($settings['sender_name']) ?>"></div>
      <div class="field"><label for="sender_email">Afzenderadres</label><input id="sender_email" type="email" value="<?= e($settings['sender_email'] ?? '') ?>"></div>
    </div>
    <div class="field-row">
      <div class="field"><label for="language">Taal</label><input id="language" type="text" value="<?= e($settings['language']) ?>"></div>
      <div class="field"><label for="date_format">Datumnotatie</label><input id="date_format" type="text" value="<?= e($settings['date_format']) ?>"></div>
    </div>
    <label class="check"><input type="checkbox" id="notify_on_assign" <?= $settings['notify_on_assign'] ? 'checked' : '' ?>> Bericht sturen wanneer iemand een taak krijgt</label>
    <label class="check" style="margin-top:.5rem"><input type="checkbox" id="notify_on_confirm" <?= $settings['notify_on_confirm'] ? 'checked' : '' ?>> Bericht sturen wanneer een taak bevestigd wordt</label>
    <label class="check" style="margin-top:.5rem"><input type="checkbox" id="absence_requires_approval" <?= !empty($settings['absence_requires_approval']) ? 'checked' : '' ?>> Afwezigheid moet goedgekeurd worden door een planner (uit = meteen geblokkeerd)</label>
    <fieldset class="tms-pick" style="margin-top:1rem"><legend><strong>Weergave afwezigheden</strong></legend>
      <div class="field-row">
        <div class="field"><label for="absence_view_planner">Voor planners</label><select id="absence_view_planner"><option value="tabs" <?= ($settings['absence_view_planner'] ?? 'calendar') === 'tabs' ? 'selected' : '' ?>>Lijst met tabbladen</option><option value="calendar" <?= ($settings['absence_view_planner'] ?? 'calendar') === 'calendar' ? 'selected' : '' ?>>Teamkalender</option><option value="dashboard" <?= ($settings['absence_view_planner'] ?? 'calendar') === 'dashboard' ? 'selected' : '' ?>>Dashboard</option></select></div>
        <div class="field"><label for="absence_view_staff">Voor medewerkers</label><select id="absence_view_staff"><option value="tabs" <?= ($settings['absence_view_staff'] ?? 'tabs') === 'tabs' ? 'selected' : '' ?>>Lijst met tabbladen</option><option value="calendar" <?= ($settings['absence_view_staff'] ?? 'tabs') === 'calendar' ? 'selected' : '' ?>>Teamkalender</option><option value="dashboard" <?= ($settings['absence_view_staff'] ?? 'tabs') === 'dashboard' ? 'selected' : '' ?>>Dashboard</option></select></div>
      </div>
      <label class="check" style="margin-top:.5rem"><input type="checkbox" id="absence_view_switch" <?= ($settings['absence_view_switch'] ?? true) ? 'checked' : '' ?>> Iedereen mag zelf tussen de weergaves wisselen</label>
    </fieldset>
    <fieldset class="tms-pick" style="margin-top:1rem"><legend><strong>Weergave vaste taken op gsm</strong></legend>
      <label class="tms-opt"><input type="radio" name="todo_mobile_style" value="tworow" <?= ($settings['todo_mobile_style'] ?? 'tworow') === 'tworow' ? 'checked' : '' ?>><span><b>Twee rijen</b><small class="muted">Titel volledig, eronder wie + knoppen</small></span></label>
      <label class="tms-opt"><input type="radio" name="todo_mobile_style" value="cards" <?= ($settings['todo_mobile_style'] ?? 'tworow') === 'cards' ? 'checked' : '' ?>><span><b>Grote kaarten</b><small class="muted">Groot afvinkrondje, vegen voor klaar of wissen</small></span></label>
      <label class="tms-opt"><input type="radio" name="todo_mobile_style" value="grouped" <?= ($settings['todo_mobile_style'] ?? 'tworow') === 'grouped' ? 'checked' : '' ?>><span><b>Gegroepeerd</b><small class="muted">Per prioriteit, met initialen</small></span></label>
    </fieldset>
    <div class="row" style="margin-top:1rem">
      <button class="btn" type="submit">Opslaan</button>
      <button class="btn btn-outline" type="button" id="test-mail">Testbericht sturen</button>
    </div>
  </div></form>
</section>

<section id="panel-koppelingen" class="panel hidden">
  <form id="koppelingen-form" class="stack">
    <div class="card"><div class="card-body">
      <h2 class="section-title">Google Maps</h2>
      <p class="muted">De browsersleutel toont de kaart in de app, de serversleutel zoekt adressen op.</p>
      <div class="field-row">
        <div class="field"><label for="maps_browser_key">Browsersleutel</label><input id="maps_browser_key" type="text" value="<?= e($settings['maps_browser_key'] ?? '') ?>" autocomplete="off"></div>
        <div class="field"><label for="maps_server_key">Serversleutel</label><input id="maps_server_key" type="text" value="<?= e($settings['maps_server_key'] ?? '') ?>" autocomplete="off"></div>
      </div>
    </div></div>

    <div class="card"><div class="card-body">
      <h2 class="section-title">Pushmeldingen (Firebase)</h2>
      <p class="muted">Deze gegevens vind je in de Firebase-console bij Projectinstellingen. Het service-account is het JSON-bestand onder "Serviceaccounts".</p>
      <div class="field-row">
        <div class="field"><label for="firebase_web_api_key">Web API-sleutel</label><input id="firebase_web_api_key" type="text" value="<?= e($settings['firebase_web_api_key'] ?? '') ?>" autocomplete="off"></div>
        <div class="field"><label for="firebase_project_id">Project-ID</label><input id="firebase_project_id" type="text" value="<?= e($settings['firebase_project_id'] ?? '') ?>" autocomplete="off"></div>
      </div>
      <div class="field-row">
        <div class="field"><label for="firebase_app_id">App-ID</label><input id="firebase_app_id" type="text" value="<?= e($settings['firebase_app_id'] ?? '') ?>" autocomplete="off"></div>
        <div class="field"><label for="firebase_vapid_key">VAPID-sleutel (Web Push-certificaat)</label><input id="firebase_vapid_key" type="text" value="<?= e($settings['firebase_vapid_key'] ?? '') ?>" autocomplete="off"></div>
      </div>
      <div class="field"><label for="firebase_service_account">Service-account (JSON)</label><textarea id="firebase_service_account" rows="5" placeholder='{"type":"service_account",...}'><?= e($settings['firebase_service_account'] ?? '') ?></textarea></div>
      <div class="row" style="margin-top:.5rem"><button class="btn btn-outline btn-sm" type="button" id="test-push">Testmelding sturen</button> <button class="btn btn-sm" type="button" data-enable-push>Meldingen aanzetten op dit toestel</button></div>
    </div></div>

    <div class="card"><div class="card-body">
      <h2 class="section-title">Actieve toestellen</h2>
      <p class="muted">Wie pushmeldingen aan heeft staan, en op welk toestel.</p>
      <?php
        $allDev = push_devices_by_user();
        $names = [];
        foreach (db_all('SELECT id, full_name, email FROM users') as $u) { $names[$u['id']] = $u['full_name'] ?: $u['email']; }
        if (!$allDev): ?>
        <p class="muted">Nog niemand heeft pushmeldingen aangezet.</p>
      <?php else: foreach ($allDev as $uid => $list): ?>
        <div class="dev-group">
          <h3 class="dev-user"><?= e($names[$uid] ?? 'Onbekend') ?> <span class="muted">(<?= count($list) ?>)</span></h3>
          <?= render_device_list($list) ?>
        </div>
      <?php endforeach; endif; ?>
    </div></div>

    <div class="card"><div class="card-body">
      <h2 class="section-title">E-mail (SMTP)</h2>
      <div class="field-row">
        <div class="field"><label for="smtp_host">SMTP-server</label><input id="smtp_host" type="text" value="<?= e($settings['smtp_host'] ?? '') ?>" placeholder="smtp.voorbeeld.be"></div>
        <div class="field"><label for="smtp_port">Poort</label><input id="smtp_port" type="number" min="1" max="65535" value="<?= (int) ($settings['smtp_port'] ?? 587) ?>"></div>
      </div>
      <div class="field-row">
        <div class="field"><label for="smtp_secure">Beveiliging</label>
          <select id="smtp_secure">
            <?php foreach (['tls' => 'STARTTLS (poort 587)', 'ssl' => 'SSL (poort 465)', 'none' => 'Geen'] as $v => $label): ?>
              <option value="<?= $v ?>" <?= ($settings['smtp_secure'] ?? 'tls') === $v ? 'selected' : '' ?>><?= $label ?></option>
            <?php endforeach; ?>
          </select>
        </div>
        <div class="field"><label for="smtp_user">Gebruikersnaam</label><input id="smtp_user" type="text" value="<?= e($settings['smtp_user'] ?? '') ?>" autocomplete="off"></div>
      </div>
      <div class="field"><label for="smtp_pass">Wachtwoord</label><input id="smtp_pass" type="password" value="" placeholder="<?= !empty($settings['smtp_pass']) ? 'Ingesteld — leeg laten om te behouden' : '' ?>" autocomplete="new-password"></div>
      <div class="row" style="margin-top:.5rem"><button class="btn btn-outline btn-sm" type="button" id="test-smtp">Testbericht sturen</button></div>
    </div></div>

    <div class="row"><button class="btn" type="submit">Koppelingen opslaan</button></div>
  </form>

  <form id="telegram-form" class="card" style="margin-top:1rem"><div class="card-body">
    <h2 class="section-title">Telegram</h2>
    <p class="muted">Gratis berichten via je eigen Telegram-bot. Maak een bot via <strong>@BotFather</strong> (stuur <code>/newbot</code>) en plak hier de token. Voeg de bot toe aan een groep met de planners voor meldingen en bevestigingen. Een chat-ID vind je door de bot een bericht te sturen en <code>https://api.telegram.org/bot&lt;token&gt;/getUpdates</code> te openen.</p>
    <div class="field"><label for="tg_token">Bot-token</label><input id="tg_token" type="password" value="" autocomplete="new-password" placeholder="<?= $tg['bot_token'] !== '' ? 'Ingesteld — leeg laten om te behouden' : '123456789:ABC…' ?>"></div>
    <div class="field"><label for="tg_group">Chat-ID van de plannersgroep</label><input id="tg_group" type="text" value="<?= e($tg['group_chat_id']) ?>" placeholder="-100123456789"></div>
    <div class="row" style="margin:-.25rem 0 .75rem"><button class="btn btn-outline btn-sm" type="button" id="detect-telegram">Detecteer chats automatisch</button></div>
    <div id="tg-detect-result" class="muted" style="margin-bottom:.75rem"></div>
    <h3 style="margin:1rem 0 .5rem">Meldingen naar de groep</h3>
    <p class="muted">Kies per soort of het bericht meteen vertrekt of eerst in de wachtrij komt. De wachtrij bundelt alles van hetzelfde soort in één bericht.</p>
    <div id="tg-group-events" style="display:grid;gap:.4rem">
    <?php foreach (TG_GROUP_EVENTS as $k => $d): $ev = $tgGroup['events'][$k]; ?>
      <div class="row tg-ev" data-kind="<?= e($k) ?>" style="justify-content:space-between;align-items:center;gap:.5rem;flex-wrap:wrap;padding:.4rem 0;border-bottom:1px solid var(--border, #eee)">
        <label class="check" style="margin:0"><input type="checkbox" class="tg-ev-on" <?= $ev['on'] ? 'checked' : '' ?>> <?= e($d['icon'] . ' ' . $d['label']) ?></label>
        <select class="tg-ev-mode" style="width:auto">
          <option value="direct" <?= $ev['mode'] === 'direct' ? 'selected' : '' ?>>Direct versturen</option>
          <option value="queue" <?= $ev['mode'] === 'queue' ? 'selected' : '' ?>>Via wachtrij</option>
        </select>
      </div>
    <?php endforeach; ?>
    </div>
    <div class="field" style="margin-top:.75rem;max-width:260px"><label for="tg_delay">Wachtrij bundelen (minuten)</label><input id="tg_delay" type="number" min="1" max="240" value="<?= (int) $tgGroup['delay'] ?>"></div>
    <h3 style="margin:1rem 0 .5rem">Persoonlijke chat-ID's (voor herinneringen)</h3>
    <?php foreach ($tgUsers as $u): ?>
      <div class="field"><label><?= e($u['full_name']) ?></label><input type="text" class="tg-user" data-id="<?= e($u['id']) ?>" value="<?= e((string) ($u['telegram_chat_id'] ?? '')) ?>" placeholder="bv. 123456789"></div>
    <?php endforeach; ?>
    <div class="row" style="margin-top:.5rem">
      <button class="btn" type="submit">Telegram opslaan</button>
      <button class="btn btn-outline btn-sm" type="button" id="test-telegram">Testbericht naar groep</button>
    </div>
  </div></form>

  <div class="card" style="margin-top:1rem"><div class="card-body">
    <h2 class="section-title">Maandoverzicht automatische taken</h2>
    <p class="muted">Elke 1e van de maand krijgen planners en beheerders een overzicht van alle automatische taken via e-mail, push en Telegram. Zolang ze het niet als gezien markeren, volgt een herinnering volgens het interval hieronder. Test hier wat je zelf zou ontvangen.</p>
    <form id="reminder-settings-form" class="stack" style="margin:.5rem 0 1rem">
      <?php $rh = (int) ($settings['monthly_remind_hours'] ?? 24); $opts = [0 => 'Geen herinneringen', 12 => 'Elke 12 uur', 24 => 'Elke dag', 48 => 'Om de 2 dagen', 72 => 'Om de 3 dagen', 168 => 'Elke week']; if (!isset($opts[$rh])) $opts[$rh] = 'Elke ' . $rh . ' uur'; ?>
      <label>Herinnering zolang niet gezien
        <select id="monthly_remind_hours">
          <?php foreach ($opts as $h => $lbl): ?><option value="<?= $h ?>" <?= $h === $rh ? 'selected' : '' ?>><?= e($lbl) ?></option><?php endforeach; ?>
        </select>
      </label>
      <label class="check"><input type="checkbox" id="mail_tracking" <?= !empty($settings['mail_tracking']) ? 'checked' : '' ?>> Bijhouden of e-mails gelezen zijn (trackingpixel, geldt voor alle e-mails)</label>
      <p class="muted" style="margin:0">Let op: een trackingpixel kan ervoor zorgen dat e-mails sneller als spam gezien worden.</p>
      <div class="row"><button class="btn btn-sm" type="submit">Opslaan</button></div>
    </form>
    <div class="row">
      <button class="btn btn-outline btn-sm" type="button" id="test-monthly">Test maandoverzicht naar mij</button>
      <button class="btn btn-outline btn-sm" type="button" id="test-monthly-reminder">Test herinnering naar mij</button>
      <a class="btn btn-outline btn-sm" href="/?page=maandoverzicht">Overzicht openen</a>
    </div>
    <p class="muted" id="monthly-test-result" style="margin-top:.5rem"></p>
    <div class="row" style="margin-top:.75rem">
      <button class="btn btn-outline btn-sm" type="button" id="test-absence-digest">Test afwezigheidsmail naar mij</button>
      <button class="btn btn-outline btn-sm" type="button" id="test-absence-weekly">Test 30-dagenoverzicht naar mij</button>
    </div>
    <p class="muted" id="absence-test-result" style="margin-top:.5rem"></p>
  </div></div>
</section>

<section id="panel-email" class="panel hidden">
  <div class="stack">
    <?php foreach ($templates as $tpl): ?>
      <form class="card template-form" data-key="<?= e($tpl['key']) ?>"><div class="card-body">
        <div class="row" style="margin-bottom:.75rem">
          <strong><?= e($tpl['display_name']) ?></strong>
          <label class="check spacer"><input type="checkbox" class="t-enabled" <?= $tpl['enabled'] ? 'checked' : '' ?>> Actief</label>
        </div>
        <div class="field"><label>Onderwerp</label><input type="text" class="t-subject" value="<?= e($tpl['subject']) ?>"></div>
        <div class="field"><label>Bericht</label><textarea class="t-body" rows="6"><?= e($tpl['body']) ?></textarea></div>
        <p class="muted">Je kunt deze plaatshouders gebruiken: {{naam}}, {{taak}}, {{datum}}, {{tijd}}, {{adres}}, {{link}}, {{bedrijf}}.</p>
        <div class="row" style="margin-top:.75rem"><button class="btn btn-sm" type="submit">Opslaan</button></div>
      </div></form>
    <?php endforeach; ?>
  </div>
</section>

<section id="panel-snelinvoer" class="panel hidden">
  <div class="row" style="margin-bottom:.5rem">
    <h2 class="section-title" style="margin:0">Snelle invoer</h2>
    <button class="btn btn-sm spacer" id="tpl-add" type="button"><?= icon('plus') ?>Voorstel toevoegen</button>
  </div>
  <p class="muted" style="margin:0 0 .75rem">Titels en omschrijvingen die het taakformulier voorstelt. Vastgezette voorstellen komen bovenaan; verborgen voorstellen worden niet meer getoond.</p>
  <div class="row" style="gap:.75rem;margin-bottom:.75rem;flex-wrap:wrap">
    <input type="search" id="tpl-search" placeholder="Zoeken…" style="max-width:18rem">
    <label class="check"><input type="checkbox" id="tpl-show-hidden"> Verborgen tonen</label>
    <span id="tpl-count" class="tpl-count"></span>
  </div>
  <div id="tpl-list" class="tpl-list"><p class="muted" style="padding:1rem">Laden…</p></div>
</section>

<section id="panel-berichten" class="panel hidden">
  <?php
    $cronFile = realpath(__DIR__ . '/../cron.php') ?: (dirname(__DIR__) . '/cron.php');
    $cronCli = '/usr/local/bin/php ' . $cronFile . ' >/dev/null 2>&1';
    $cronKey = (string) config('cron_key', '');
    $cronUrl = base_url('/cron.php?key=' . ($cronKey !== '' ? rawurlencode($cronKey) : 'JOUW_CRON_SLEUTEL'));
    $cronCurl = 'curl -s "' . $cronUrl . '" >/dev/null 2>&1';
  ?>
  <div class="card" style="margin-bottom:1.25rem"><div class="card-body">
    <h2 class="section-title">Cronjob instellen (cPanel)</h2>
    <p class="muted">Zonder cronjob vertrekken de gebundelde meldingen niet vanzelf.</p>
    <ol class="muted" style="margin:.5rem 0 1rem 1.25rem">
      <li>Open cPanel en ga naar <strong>Geavanceerd → Cronjobs</strong>.</li>
      <li>Kies bij "Algemene instellingen": <strong>Eens per vijf minuten</strong> (<code>*/5 * * * *</code>).</li>
      <li>Plak het commando hieronder in het veld "Opdracht" en klik op <strong>Nieuwe cronjob toevoegen</strong>.</li>
    </ol>
    <div class="field"><label>Commando (aanbevolen)</label>
      <div class="row"><input type="text" readonly value="<?= e($cronCli) ?>" class="cron-cmd" style="flex:1;font-family:monospace" onclick="this.select()">
      <button class="btn btn-outline btn-sm" type="button" data-copy="<?= e($cronCli) ?>">Kopiëren</button></div>
    </div>
    <p class="muted" style="margin:.25rem 0 1rem">Pad naar het script: <code><?= e($cronFile) ?></code>. Werkt <code>/usr/local/bin/php</code> niet, probeer dan <code>php</code> of <code>/usr/bin/php</code>.</p>
    <div class="field"><label>Alternatief via URL</label>
      <div class="row"><input type="text" readonly value="<?= e($cronCurl) ?>" style="flex:1;font-family:monospace" onclick="this.select()">
      <button class="btn btn-outline btn-sm" type="button" data-copy="<?= e($cronCurl) ?>">Kopiëren</button></div>
    </div>
    <?php if ($cronKey === ''): ?>
      <p class="muted" style="margin-top:.25rem">Voor de URL-variant moet je eerst <code>cron_key</code> invullen in <code>config.php</code>.</p>
    <?php endif; ?>
  </div></div>
  <script>
    document.querySelectorAll('[data-copy]').forEach(function (b) {
      b.addEventListener('click', function () {
        var t = b.getAttribute('data-copy');
        (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () {
          b.textContent = 'Gekopieerd'; setTimeout(function () { b.textContent = 'Kopiëren'; }, 1500);
        }).catch(function () { b.previousElementSibling.select(); document.execCommand('copy'); });
      });
    });
  </script>
  <div class="stats-row" id="delivery-stats"></div>

  <div class="row" style="margin:1.25rem 0 .75rem">
    <h2 class="section-title" style="margin:0">Wachtrij</h2>
    <button class="btn btn-outline btn-sm spacer" id="queue-refresh">Vernieuwen</button>
    <button class="btn btn-sm" id="queue-send-all">Alles nu versturen</button>
  </div>
  <p class="muted" style="margin-bottom:.75rem">Nieuwe toewijzingen wachten even, zodat meerdere taken in één bericht vertrekken.</p>
  <div class="card"><div class="table-wrap">
    <table>
      <thead><tr><th>Medewerker</th><th>Taak</th><th>Vertrekt</th><th>Opmerking</th><th></th></tr></thead>
      <tbody id="queue-body"><tr><td colspan="5" class="muted">Laden…</td></tr></tbody>
    </table>
  </div></div>

  <div class="row" style="margin:1.5rem 0 .75rem">
    <h2 class="section-title" style="margin:0">Verzonden berichten</h2>
    <button class="btn btn-outline btn-sm spacer" id="retry-all">Alle mislukte opnieuw proberen</button>
    <button class="btn btn-outline btn-sm" id="delivery-purge">Opschonen…</button>
  </div>
  <div class="filter-row" id="delivery-filters">
    <button class="btn btn-sm" data-filter="all">Alles</button>
    <button class="btn btn-outline btn-sm" data-filter="failed">Mislukt</button>
    <button class="btn btn-outline btn-sm" data-filter="opened">Geopend</button>
    <button class="btn btn-outline btn-sm" data-filter="unopened">Niet geopend</button>
    <button class="btn btn-outline btn-sm" data-filter="email">E-mail</button>
    <button class="btn btn-outline btn-sm" data-filter="push">Push</button>
    <button class="btn btn-outline btn-sm" data-filter="telegram">Telegram</button>
  </div>
  <div class="list-tools">
    <input type="search" id="delivery-q" placeholder="Zoek op ontvanger of onderwerp…">
    <button class="btn btn-danger btn-sm" id="delivery-del-sel" disabled>Geselecteerde verwijderen</button>
    <span class="muted list-count" id="delivery-count"></span>
  </div>
  <div class="card"><div class="table-wrap">
    <table>
      <thead><tr><th class="col-check"><input type="checkbox" id="delivery-all" aria-label="Alles op deze pagina selecteren"></th><th>Wanneer</th><th>Soort</th><th>Ontvanger</th><th>Onderwerp</th><th>Status</th><th></th></tr></thead>
      <tbody id="delivery-body"><tr><td colspan="7" class="muted">Laden…</td></tr></tbody>
    </table>
  </div></div>
  <div class="pager" id="delivery-pager"></div>
  <div class="card" style="margin-top:1rem"><div class="card-body row" style="gap:.75rem;flex-wrap:wrap">
    <label for="delivery-days"><strong>Automatisch opschonen</strong><br><span class="muted">Berichten ouder dan dit aantal dagen worden elke dag verwijderd (0 = nooit).</span></label>
    <input type="number" id="delivery-days" min="0" max="3650" style="max-width:7rem">
    <button class="btn btn-outline btn-sm" id="delivery-days-save">Bewaren</button>
  </div></div>
  <p class="muted" style="margin-top:.5rem">"Geopend" werkt wanneer de ontvanger afbeeldingen toelaat in zijn mailprogramma. Een mislukt bericht kan maximaal 5 keer verstuurd worden.</p>
</section>

<section id="panel-update" class="panel hidden">
  <div class="card"><div class="card-body">
    <div class="row" style="margin-bottom:1rem">
      <div>
        <strong>Nieuwe versie installeren</strong>
        <p class="muted">Huidige versie: <span id="cur-version"><?= e(app_version()) ?></span></p>
      </div>
    </div>
    <p class="muted" style="margin-bottom:1rem">Kies het zip-bestand met de nieuwe versie. Er wordt eerst automatisch een back-up gemaakt van de huidige bestanden én van de volledige database. Je eigen <code>config.php</code> en de map met foto's blijven ongewijzigd.</p>

    <div class="dropzone" id="dropzone">
      <input type="file" id="package" accept=".zip,application/zip" hidden>
      <?= icon('download') ?>
      <p><strong>Sleep hier je zip-bestand</strong> of <button type="button" class="linklike" id="browse">kies een bestand</button></p>
      <p class="muted" id="file-name">Nog geen bestand gekozen.</p>
    </div>

    <div class="row" style="margin-top:1rem">
      <button class="btn" id="start-update" disabled>Bijwerken starten</button>
      <span class="muted" id="update-hint">De pagina niet sluiten tijdens het bijwerken.</span>
    </div>

    <div id="update-progress" class="hidden" style="margin-top:1.25rem">
      <div class="progress-head">
        <span id="progress-step">Bezig…</span>
        <span id="progress-pct">0%</span>
      </div>
      <div class="progress"><div class="progress-bar" id="progress-bar" style="width:0%"></div></div>
      <div class="logbox" id="logbox" aria-live="polite"></div>
    </div>
  </div></div>

  <h2 class="section-title" style="margin-top:1.5rem">Back-ups</h2>
  <div data-backup-manager data-allow-restore="0"></div>
  <p class="muted" style="margin-top:.5rem">Back-ups staan in de map <code>storage/backups</code> op de server.</p>
</section>

<section id="panel-backup" class="panel hidden">
  <div class="card"><div class="card-body">
    <div class="row" style="margin-bottom:.75rem">
      <div>
        <strong>Back-up &amp; herstel</strong>
        <p class="muted">Elke dag wordt automatisch een back-up gemaakt. Oude back-ups worden vanzelf verwijderd volgens de bewaarregels hieronder.</p>
      </div>
      <button class="btn btn-sm spacer" id="backup-now">Nu back-up maken</button>
    </div>
    <p class="muted" id="backup-status">Laden…</p>
  </div></div>

  <div class="card" style="margin-top:1rem"><div class="card-body">
    <strong>Back-up terugzetten vanaf je computer</strong>
    <p class="muted">Kies een eerder gedownload back-up zip-bestand. Vóór het terugzetten wordt eerst een veiligheidsback-up gemaakt.</p>
    <div class="row" style="margin-top:.5rem">
      <input type="file" id="backup-file" accept=".zip,application/zip">
      <label class="check"><input type="checkbox" id="backup-file-files"> Ook bestanden terugzetten</label>
      <button class="btn btn-outline btn-sm" id="backup-upload-restore">Terugzetten</button>
    </div>
  </div></div>

  <div class="card" style="margin-top:1rem"><div class="card-body">
    <strong>Bewaarregels</strong>
    <div class="row" style="gap:.75rem;flex-wrap:wrap;margin-top:.5rem">
      <label>Bewaartermijn (dagen, 0 = onbeperkt) <input type="number" id="bk-days" min="0" max="3650" style="max-width:7rem"></label>
      <label>Maximum aantal (0 = onbeperkt) <input type="number" id="bk-max" min="0" max="3650" style="max-width:7rem"></label>
      <button class="btn btn-outline btn-sm" id="bk-rules-save">Bewaren</button>
    </div>
    <p class="muted" style="margin-top:.35rem">De nieuwste back-up wordt nooit verwijderd.</p>
  </div></div>

  <h2 class="section-title" style="margin-top:1.5rem">Beschikbare back-ups</h2>
  <div data-backup-manager data-allow-restore="1" id="backup-list-body"></div>
  <p class="muted" style="margin-top:.5rem">Terugzetten vervangt alle gegevens door die van de back-up. Kies "ook bestanden" alleen als je ook een oudere versie van de app wilt terugzetten.</p>
</section>
<?php layout_footer(['instellingen.js']); ?>
