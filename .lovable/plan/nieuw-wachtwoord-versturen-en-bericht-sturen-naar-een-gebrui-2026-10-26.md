# Nieuw wachtwoord versturen en bericht sturen naar een gebruiker (v1.8.77)

## Wat je krijgt
In Instellingen > Gebruikers krijgt elke gebruiker twee nieuwe knoppen naast de bestaande wachtwoordknop.

**1. "Nieuw wachtwoord versturen"**
- De app maakt zelf een veilig wachtwoord (bv. `Kasteel-4827-mz`).
- Je kiest hoe het verstuurd wordt: E-mail, Telegram of beide (Telegram alleen als die gebruiker gekoppeld is).
- Het bericht bevat het wachtwoord, de inloglink en de vraag om het daarna te wijzigen via "Mijn account".
- Het oude wachtwoord en "aangemeld blijven" op andere toestellen stoppen meteen.
- Lukt versturen niet, dan zie je het wachtwoord één keer op het scherm zodat je het zelf kunt doorgeven.

**2. "Bericht sturen"**
- Venster met onderwerp (voor e-mail) en een tekstvak.
- Kanaal kiezen: E-mail, Telegram of beide.
- Na versturen zie je per kanaal of het gelukt is. Het bericht verschijnt ook in "Verzonden berichten".

Alleen beheerders zien deze knoppen (zoals de huidige wachtwoordknop).

## Technische details
- `api.php`: nieuwe acties `admin-user-send-password` (require_admin, random wachtwoord, password_hash, remember-tokens van die gebruiker wissen, verzenden via `send_mail` en `telegram_send(telegram_user_chat())`, response met per-kanaal resultaat en wachtwoord alleen als alles faalde) en `admin-user-message` (require_admin, onderwerp/tekst valideren, tg_escape, zelfde verzendhelpers met logging).
- `assets/instellingen.js`: twee knoppen + dialogen in de gebruikersrij, kanaalkeuze met Telegram uitgeschakeld als er geen chat-ID is (`admin-users` geeft `has_telegram` mee).
- Teksten in het Nederlands; `version.php` naar 1.8.77; nieuwe `werkplanning-v1.8.77.zip` in Files.
