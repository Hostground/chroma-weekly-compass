<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Reference material
- `reference/werkplanning-php/` holds the latest PHP/MySQL version of this app and is where new features are built when the user asks; never import it into the TanStack build. Every PHP change bumps `version.php` and ships as a `werkplanning-vX.Y.Z.zip` in Files, because the app's self-updater only applies a newer version number.
- PHP calendar filtering lives in `assets/calendar-filters.js`, loaded before `kalender.js`, so recurring and single tasks use the same tested predicates.
- PHP scroll restoration lives in the head-loaded `assets/scroll-position.js`; planning must report tasks, todos and absences ready and persist its date range before restoring an anchor, because independent asynchronous lists and infinite loading otherwise change the saved position.
- Generated PHP recurring tasks must persist `tasks.all_day` explicitly; one-time data repairs use the transactional `app_migrations` ledger before task reads, so later manual edits and completed history remain untouched.
- PHP absence logic shared by the page and tests lives in `assets/absence-utils.js` (loaded before `afwezigheid.js`); the absences page view is an admin setting per role, so view rules stay pure and testable.

- PHP absence planner emails live in `includes/absence-mail.php` (queue bundling + Monday overview); pure rules are tested in `tests/absence-mail.test.php` so recipient and timing rules stay verifiable without MySQL.
