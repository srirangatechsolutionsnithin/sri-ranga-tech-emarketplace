# UI notes: sizing, spacing and Windows validation

## Windows "everything is too big": root cause
All three stylesheets (`assets/store/store.css`, `account/account.css`, `admin/admin.css`) shared this block:

    @media(min-width:1800px){html{font-size:106.25%}}   /* 17px */
    @media(min-width:2400px){html{font-size:118.75%}}   /* 19px */
    @media(min-width:3200px){html{font-size:131.25%}}   /* 21px */

Every size is in `rem`, so on a 1920-wide Windows monitor at 100% scaling the whole UI rendered about 6% larger than
designed, and about 19% larger at 2560. The block is removed; the root is `html{font-size:100%}` (the user's browser
setting, 16px by default). Measured in Chromium before the change: root 17px at 1920 and 19px at 2560; after: 16px at every width.

Windows display scaling (125% to 200%) and browser zoom (80% to 150%) both change the CSS viewport width and the device pixel
ratio. The layout adapts through breakpoints and fluid grids; there is no `zoom` or `transform: scale` anywhere.

## Shared base
The first 282 lines of the three stylesheets (tokens, reset, buttons, forms, tables, dialogs) are intentionally identical.
`test/ui-design-system.test.js` fails if they drift. Change them in all three files together.

## Spacing and cards
* Spacing uses the `--sp-*` tokens (4px steps). Hero, section and card padding were reduced; the storefront home page is about 15% shorter at 1920.
* `.grid.bal` balances small fixed sets (3, 4 or 6 cards) so there is no orphan row.
* Planning-tool cards and portal dashboard panels stretch to equal height per row; actions stay at the bottom of the card.

## Manual verification on Windows (Chrome and Edge)
1. Open the site. Press F12, Console, run `getComputedStyle(document.documentElement).fontSize`. It must print `16px` at any window width.
2. For each Windows scale (Settings, System, Display, Scale: 100, 125, 150, 175, 200%) and for browser zoom 80, 90, 100, 110, 125 and 150%:
   open `/`, `/account/` and `/admin/`. Nothing may be clipped, there must be no horizontal scrollbar, and the header must stay one or two rows.
3. At 100% on a 1920x1080 screen the header bar is about 72px tall and buttons about 44px. If they are larger, a stale cached stylesheet is loading: hard refresh (Ctrl+F5).
4. Check light and dark (moon/sun button), the compare dialog and the quote form.
5. Resize the window from 1920 down to 360px wide and confirm the navigation scrolls instead of overflowing.

Automated checks run in Chromium (emulated device pixel ratio 1 to 2 and zoom 80 to 150%) are described in the pull request; a real Windows display was not available.

## "The site still looks enlarged after deploying": check which build is live
The storefront page and its stylesheet are copies published to the web root (`$STOREFRONT_DIR`) by `deploy.sh`, `update.sh` or `configure.sh`.
They only change when that step runs on a checkout that already contains the change (`git pull` first).

Since the build-id change, every published page carries a build id:
* view-source of `https://emarket.sri-ranga.com/` and look for `<meta name="emarket-build" content="...">`, or run
  `document.querySelector('meta[name=emarket-build]').content` in the console. An empty value or a missing tag means the old page is still published.
* the stylesheet link must read `/assets/store/store.css?v=<same id>`.
* `curl -s https://emarket.sri-ranga.com/assets/store/store.css | grep -c "Root size is"` must print `1`; `0` means an old stylesheet is on disk.
* on the server: `cd <checkout> && git log -1 --oneline && sudo bash deploy/linux/update.sh --dry-run`, then `update.sh`.
* in the browser: `getComputedStyle(document.documentElement).fontSize` must be `16px`.

If all of the above are right and the page still feels large, the cause is the Windows display scale or browser zoom, not the site: at 125% to 150%
scaling a 1920x1080 screen has a CSS viewport of 1536 to 1280px, and the site is designed for that. Send the scale, zoom, window size and a screenshot.
