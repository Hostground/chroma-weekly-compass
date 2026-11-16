<?php
declare(strict_types=1);
require_once __DIR__ . '/../includes/layout.php';

$me = require_login(false);
ensure_account_columns();
$prefs = user_prefs((string) $me['id']);
$tgRow = db_one('SELECT telegram_chat_id FROM users WHERE id = ?', [$me['id']]);
$tgChat = (string) ($tgRow['telegram_chat_id'] ?? '');
$tgOn = telegram_configured();
$planner = is_planner();
$calUrl = calendar_feed_url((string) $me['id']);

$check = static function (string $key, string $label, string $hint) use ($prefs): string {
    return '<label class="pref-row"><input type="checkbox" name="' . e($key) . '"' . ($prefs[$key] ? ' checked' : '') . '>'
        . '<span><span class="pref-label">' . e($label) . '</span><span class="muted small">' . e($hint) . '</span></span></label>';
};

layout_header('Mijn account', 'account', '', 'Mijn account');
?>
<div class="account-grid">

<form id="acc-profile" class="card"><div class="card-body">
  <h2 class="section-title">Mijn gegevens</h2>
  <div class="field"><label for="acc-name">Naam</label><input id="acc-name" name="full_name" type="text" maxlength="255" required value="<?= e((string) $me['full_name']) ?>"></div>
  <div class="field"><label for="acc-email">E-mailadres</label><input id="acc-email" name="email" type="email" maxlength="255" required value="<?= e((string) $me['email']) ?>" data-original="<?= e((string) $me['email']) ?>"></div>
  <div class="field" id="acc-email-pass" hidden><label for="acc-email-pw">Huidig wachtwoord (nodig om je e-mail te wijzigen)</label><input id="acc-email-pw" name="current_password" type="password" autocomplete="current-password"></div>
  <div class="field"><label for="acc-phone">Telefoon</label><input id="acc-phone" name="phone" type="tel" maxlength="64" value="<?= e((string) ($me['phone'] ?? '')) ?>"></div>
  <button class="btn" type="submit">Gegevens opslaan</button>
</div></form>

<form id="acc-password" class="card"><div class="card-body">
  <h2 class="section-title">Wachtwoord wijzigen</h2>
  <div class="field"><label for="acc-pw-cur">Huidig wachtwoord</label><input id="acc-pw-cur" name="current_password" type="password" autocomplete="current-password" required></div>
  <div class="field"><label for="acc-pw-new">Nieuw wachtwoord</label><input id="acc-pw-new" name="new_password" type="password" autocomplete="new-password" minlength="8" required></div>
  <div class="field"><label for="acc-pw-rep">Herhaal nieuw wachtwoord</label><input id="acc-pw-rep" name="repeat" type="password" autocomplete="new-password" minlength="8" required></div>
  <button class="btn" type="submit">Wachtwoord wijzigen</button>
</div></form>

<?php
$uidMe = (string) $me['id'];
$chOff = [
    'email' => trim((string) ($me['email'] ?? '')) === '' ? 'Je hebt geen e-mailadres ingevuld.' : '',
    'push' => push_configured() ? '' : 'Pushmeldingen zijn nog niet ingesteld door de beheerder.',
    'telegram' => !$tgOn ? 'Telegram is nog niet ingesteld door de beheerder.' : ($tgChat === '' ? 'Koppel eerst je Telegram hieronder.' : ''),
];
$chIcon = ['email' => icon('mail', 'np-ico'), 'push' => icon('smartphone', 'np-ico'), 'telegram' => icon('send', 'np-ico')];
$sw = static function (string $attrs, bool $on, bool $off): string {
    return '<label class="np-cell"><input type="checkbox" class="np-sw" ' . $attrs . ($on ? ' checked' : '') . ($off ? ' disabled' : '') . '><span class="np-track"></span></label>';
};
$locks = user_mail_locks($uidMe);
$rowsHtml = static function (array $kinds) use ($prefs, $chOff, $sw, $locks): string {
    $h = '';
    foreach ($kinds as $k => $def) {
        $lock = $locks[$k] ?? '';
        $h .= '<div class="np-row" role="row"><div class="np-name" role="rowheader"><span>' . e($def['label']) . '</span><small>' . e($def['tip']) . '</small>'
            . ($lock !== '' ? '<small class="np-lock">E-mail ingesteld door beheerder</small>' : '') . '</div>';
        foreach (NOTIFY_CHANNELS as $c => $cl) {
            if (isset($def['channels']) && !in_array($c, $def['channels'], true)) { $h .= '<span class="np-cell"></span>'; continue; }
            if ($c === 'email' && $lock !== '') {
                $h .= $sw('data-locked="1" aria-label="' . e($def['label'] . ' via ' . $cl) . '"', $lock === 'force_on', true);
                continue;
            }
            $h .= $sw('data-kind="' . e($k) . '" data-channel="' . e($c) . '" aria-label="' . e($def['label'] . ' via ' . $cl) . '"', !empty($prefs[$k][$c]), $chOff[$c] !== '');
        }
        $h .= '</div>';
    }
    return $h;
};
$mine = []; $plan = [];
foreach (NOTIFY_KINDS as $k => $def) {
    if (!notify_kind_visible($def['who'], $uidMe, $planner)) continue;
    if ($def['who'] === 'planner') $plan[$k] = $def; else $mine[$k] = $def;
}
?>
<div id="acc-prefs" class="card"><div class="card-body">
  <div class="np-title"><h2 class="section-title">Meldingen</h2><span class="np-saved" id="np-saved" hidden>Bewaard ✓</span></div>
  <p class="muted small">Wijzigingen worden meteen bewaard.</p>
  <div class="np-table" role="table">
    <div class="np-row np-head" role="row"><div class="np-name"></div>
      <?php foreach (NOTIFY_CHANNELS as $c => $cl): ?>
        <div class="np-col<?= $chOff[$c] !== '' ? ' is-off' : '' ?>" role="columnheader"><?= $chIcon[$c] ?><span><?= e($cl) ?></span></div>
      <?php endforeach; ?>
    </div>
    <div class="np-row np-allrow" role="row"><div class="np-name"><span>Alles</span></div>
      <?php foreach (NOTIFY_CHANNELS as $c => $cl): ?>
        <?= $sw('data-all="' . e($c) . '" aria-label="Alles via ' . e($cl) . '"', false, $chOff[$c] !== '') ?>
      <?php endforeach; ?>
    </div>
    <?php if ($mine): ?><div class="np-group">Voor mij</div><?= $rowsHtml($mine) ?><?php endif; ?>
    <?php if ($plan): ?><div class="np-group">Alleen voor planners</div><?= $rowsHtml($plan) ?><?php endif; ?>
  </div>
  <?php foreach (NOTIFY_CHANNELS as $c => $cl): if ($chOff[$c] === '') continue; ?>
    <p class="np-offnote"><?= $chIcon[$c] ?><span><b><?= e($cl) ?>:</b> <?= e($chOff[$c]) ?></span>
      <?php if ($c === 'telegram' && $tgOn): ?><a class="btn btn-outline btn-sm" href="#acc-telegram">Telegram koppelen</a><?php endif; ?></p>
  <?php endforeach; ?>
  <p class="muted small" style="margin-top:.75rem">Meldingen in de app zelf (het belletje) krijg je altijd.</p>
</div></div>

<form id="acc-telegram" class="card"><div class="card-body">
  <h2 class="section-title">Telegram</h2>
  <?php if (!$tgOn): ?>
    <p class="muted">Telegram is nog niet ingesteld door de beheerder.</p>
  <?php else: ?>
    <?php $tgLink = telegram_link_url((string) $me['id']); ?>
    <p class="muted small" style="margin-bottom:.75rem">Ontvang herinneringen<?= $planner ? ' en meldingen' : '' ?> rechtstreeks in Telegram.
      Klik op <b>Koppel met Telegram</b> en druk in Telegram op <b>Start</b>. Dat is alles.</p>
    <div id="acc-tg-status" class="row" style="gap:.5rem;flex-wrap:wrap;align-items:center;margin-bottom:.75rem" data-linked="<?= $tgChat !== '' ? '1' : '0' ?>">
      <span id="acc-tg-badge" class="badge" style="<?= $tgChat !== '' ? '' : 'display:none' ?>">✅ Gekoppeld</span>
      <?php if ($tgLink !== ''): ?>
        <a class="btn" id="acc-tg-link" href="<?= e($tgLink) ?>" target="_blank" rel="noopener"><?= $tgChat !== '' ? 'Opnieuw koppelen' : 'Koppel met Telegram' ?></a>
      <?php else: ?>
        <span class="muted small">De bot kon niet bereikt worden; vul je chat-ID handmatig in.</span>
      <?php endif; ?>
      <button class="btn btn-outline" type="button" id="acc-tg-unlink" style="<?= $tgChat !== '' ? '' : 'display:none' ?>">Ontkoppelen</button>
    </div>
    <p id="acc-tg-wait" class="muted small" style="display:none">Wachten tot je in Telegram op <b>Start</b> drukt…</p>
    <details style="margin-bottom:.75rem"><summary class="muted small">Handmatig chat-ID invullen</summary>
    <div class="field"><label for="acc-tg-chat">Mijn Telegram chat-ID</label><input id="acc-tg-chat" name="chat_id" type="text" inputmode="numeric" maxlength="21" value="<?= e($tgChat) ?>" placeholder="Bijv. 123456789"></div>
    </details>

    <div class="row" style="gap:.5rem;flex-wrap:wrap">
      <button class="btn" type="submit">Opslaan</button>
      <button class="btn btn-outline" type="button" id="acc-tg-test">Testbericht</button>
    </div>
  <?php endif; ?>
</div></form>

<section class="card" id="acc-calendar"><div class="card-body">
  <h2 class="section-title">Google Agenda</h2>
  <p class="muted small" style="margin-bottom:.75rem"><?= $planner ? 'Alle taken' : 'Je eigen taken' ?> verschijnen automatisch in je persoonlijke agenda. Houd deze link geheim.</p>
  <input type="text" id="acc-cal-url" readonly value="<?= e($calUrl) ?>" style="width:100%;margin-bottom:.75rem" onclick="this.select()">
  <div style="display:flex;gap:.5rem;flex-wrap:wrap">
    <a class="btn" id="acc-cal-add" target="_blank" rel="noopener" href="https://calendar.google.com/calendar/r?cid=<?= rawurlencode(preg_replace('#^https?://#', 'webcal://', $calUrl)) ?>">Toevoegen aan Google Agenda</a>
    <button type="button" class="btn btn-outline" id="acc-cal-copy">Kopiëren</button>
    <a class="btn btn-outline" id="acc-cal-webcal" href="<?= e(preg_replace('#^https?://#', 'webcal://', $calUrl)) ?>" hidden>Open in agenda-app</a>
    <button type="button" class="btn btn-outline" id="acc-cal-mail">Mail mij de link</button>
    <button type="button" class="btn btn-outline" id="acc-cal-reset">Nieuwe link maken</button>
  </div>
  <p class="muted small" id="acc-cal-mobile" hidden style="margin-top:.75rem"><b>Op je gsm:</b> in de Google Agenda-app kan je geen agenda via een link toevoegen. Tik op <b>Mail mij de link</b> en open die mail op een computer (Google Agenda &gt; Andere agenda's &gt; + &gt; Via URL). Daarna verschijnt alles vanzelf ook op je gsm. Op een iPhone kan je ook <b>Open in agenda-app</b> gebruiken.</p>
  <p class="muted small" style="margin-top:.75rem">Werkt de knop niet? Open Google Agenda op je computer &gt; Andere agenda's &gt; + &gt; Via URL en plak de link. Google ververst de agenda zelf, meestal om de paar uur.</p>
</div></section>

<section class="card"><div class="card-body">
  <h2 class="section-title">Aanmelden met vingerafdruk</h2>
  <p class="muted small" style="margin-bottom:.75rem">Meld je aan met je vingerafdruk, gezicht of schermvergrendeling in plaats van je wachtwoord. Beheer hier je toestellen.</p>
  <button type="button" class="btn" data-bio-manage hidden><?= icon('fingerprint') ?>Toestellen beheren</button>
  <p class="muted small" data-bio-unsupported>Dit toestel of deze browser ondersteunt geen aanmelden met vingerafdruk.</p>
</div></section>

<section class="card"><div class="card-body">
  <h2 class="section-title">Afmelden</h2>
  <a class="btn btn-outline" href="/?page=uitloggen"><?= icon('log-out') ?>Uitloggen</a>
</div></section>

</div>
<?php
layout_footer(['account.js']);
