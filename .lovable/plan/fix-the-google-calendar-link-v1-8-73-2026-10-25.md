# Fix the Google Calendar link (v1.8.73)

## What goes wrong now
1. **Tasks without a set time** show up in Google from 01:00 to 24:00. The calendar link ignores the "no set time" setting on the task. It only guesses from the clock time, and because of the time difference that guess comes out as 01:00.
2. **Adding on a phone does not work.** The "Add to Google Calendar" button opens a web page that the Google Calendar app on a phone does not support. Google only lets you add a calendar by link from a computer.

## What changes
- Tasks marked "no set time" (and the existing all-day cases) appear in Google as an **all-day item** on the right date, with no time. Google gets a new ID for these items, so it replaces the old 01:00–24:00 versions on its next refresh.
- The Google Calendar block on "Mijn account" gets new behaviour on a phone:
  - A **"Open in agenda-app"** button (a webcal link). iPhone users can subscribe straight from Apple Calendar with it.
  - A clear message: "In the Google app you can't add this on a phone. Open Google Calendar on a computer once, or tap the button below to email the link to yourself." After that it syncs to your phone automatically.
  - A **"Mail mij de link"** button that sends the link to your own email address.
- On a computer the existing button stays as it is.

## Technical details
- `includes/calendar.php`: `$allDay = task_is_all_day($t) || <existing checks>`. Calculate the all-day date in the local timezone, and use the date from `starts_at` (UTC midnight read as a local date). New UID suffix `-d3`.
- `pages/account.php` + `assets/account.js`: detect mobile (`matchMedia('(pointer:coarse)')` / UA) to show the webcal button and the explanation.
- `api.php`: new action `account-calendar-mail` that uses the existing mail function to send the feed URL to the user.
- `version.php` becomes 1.8.73, delivered as `werkplanning-v1.8.73.zip`.
