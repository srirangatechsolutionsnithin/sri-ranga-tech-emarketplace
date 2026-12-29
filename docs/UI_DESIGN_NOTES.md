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
ratio. The layout adapts through breakpoints and fluid grids rather than page-level zoom. The existing desktop type scales (93.75% storefront, 87.5% consoles) are retained; touch/narrow layouts restore the browser default root to avoid undersized text and targets.

## Shared base: "Ember Lattice"
The design system lives in one file, `design/ui-base.css` (tokens, themes, reset, plates, buttons, forms, dropdowns, tables, dialogs, toast).
`node scripts/sync-ui-base.js` copies it between the `/*@BASE:START*/` and `/*@BASE:END*/` markers of `assets/store/store.css`,
`account/account.css` and `admin/admin.css`; `test/ui-design-system.test.js` fails if any copy drifts. Edit the source, then run the script.

Direction: solid plates with hairline edges and small radii (no glass blur), luminous saffron edge-light, a static lattice
atmosphere, technical micro-labels (`.kicker`), corner registration marks on focal plates (`.ticks`), and a dark "command deck"
surface (`--deck*`) used for the hero, mega-menu feature panel and footer in both themes. Brand colours and fonts are unchanged.

Storefront structure: utility strip (scrolls away) + brand/search/account/quote-basket bar + navigation bar with mega menus
(`store-nav.js`; hover on mouse, click/Enter on touch and keyboard, Escape closes, drawer below 64rem). Product cards are
"spec plates" (`.pc`), the catalogue page uses a filter rail (`#frail`) with category facets and counts, product detail is a
two-panel dialog, and the quote page is a two-column workspace (items and totals, then the request form).

## Spacing and cards
* Shared spacing uses compact `--sp-*` tokens (6, 8, 12, 14, 16 and 24px at a 16px root). Cards, fields, section headings, navigation, statuses and table actions use tighter internal padding; product images and document layouts retain their existing proportions.
* Fine-pointer desktop controls use a 2.125rem default button height, 2rem compact control height and 2.25rem field height (about 32, 30 and 34px at the existing storefront 15px root; 30, 28 and 32px in the consoles). On narrow or coarse-pointer screens, primary shared controls and fields use a 44px minimum, and form inputs retain 16px text. The existing desktop type scale, brand colours, typefaces, focus treatment and existing routes remain unchanged.
* Console-specific density rules live in `design/ui-app.css` and are synchronized to account and admin by the same script. Status badges size to their content rather than reserving a large minimum width.
* The planner's More tools menu uses a consistent grid per design view (three columns for logical/physical, four for the fully populated visual view). Equal-width, equal-height tiles fill the tracks with a small uniform gap; a final partial row stays left-aligned. The toolbar's fixed-width icon rule must not apply to these palette tiles. Keep popup placement and existing hover, click, keyboard and touch behavior intact.
* `.grid.bal` balances small fixed sets (3, 4 or 6 cards) so there is no orphan row.
* Planning-tool cards and portal dashboard panels stretch to equal height per row; actions stay at the bottom of the card.

## Manual verification on Windows (Chrome and Edge)
1. Open the site. Press F12, Console, run `getComputedStyle(document.documentElement).fontSize`. At the default browser font setting it prints `15px` in the storefront and `14px` in the consoles on fine-pointer desktop screens and `16px` on touch/narrow screens.
2. For each Windows scale (Settings, System, Display, Scale: 100, 125, 150, 175, 200%) and for browser zoom 80, 90, 100, 110, 125 and 150%:
   open `/`, `/account/` and `/admin/`. Nothing may be clipped, there must be no horizontal scrollbar, and the header must stay one or two rows.
3. At 100% on a 1920x1080 screen, fine-pointer buttons should be approximately 32px tall and fields 34px; touch and narrow screens retain larger targets. If the older sizing persists, verify the published build ID and hard refresh (Ctrl+F5).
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
* in the browser: `getComputedStyle(document.documentElement).fontSize` should match the desktop or touch scale above.

If all of the above are right and the page still feels large, also check Windows display scale and browser zoom: at 125% to 150%
scaling a 1920x1080 screen has a CSS viewport of 1536 to 1280px, and the site is designed for that. Send the scale, zoom, window size and a screenshot.

## Accessibility checks (WCAG 2.2 AA)
Run in Chromium on the storefront (4 views), customer portal (12 tabs) and admin (14 tabs), in light and dark, with a mocked API (empty data, layout only):
* No images without `alt`, no buttons or links without a name, no unlabelled form fields, no duplicate ids, no skipped heading levels, one `main`/`nav`/`header` landmark, `lang="en"`, no interactive target under 24x24 CSS px.
* Keyboard: the first Tab stop is the skip link; 45 consecutive Tab stops per UI all show a visible focus ring. `prefers-reduced-motion` reduces transitions to about 0.
* Contrast: dark-theme table headers (4.3:1), tags (3.7:1) and placeholders (4.4:1) were below 4.5:1 and are fixed (lighter header tint, cream tag text, stronger placeholder). The decorative category numerals are now `aria-hidden`. `test/ui-contrast.test.js` computes the token contrast in both themes and fails below 4.5:1.
* Limits: this was a scripted check, not a screen-reader session; text over gradient backgrounds was measured from rendered pixels only for items the script flagged.


## Responsive screenshot refinements
* Customer and staff shells use the same CSS/JS drawer query: up to 47.99rem, or a coarse primary pointer up to 63.99rem. This covers phones using Chrome's desktop-site viewport (commonly 980 CSS px), while fine-pointer tablets/desktop retain the existing navigation. Both portal cores wait for DOMContentLoaded before booting, so a fast session response cannot reveal the shell before its local navigation scripts have run. The early, same-origin theme initializer applies the saved theme or OS preference before styles render.
* Notification headers and footers are full-width inside a single branded card. Shared compact panel padding must not inset these bands. The quote search panel keeps its results bounded; the basket card is independently content-sized rather than forced to match the search panel height.
* Quick planning estimates open one native, labelled modal for all five calculators. Closing it leaves the form and grid unchanged. Only the explicit add-to-quote action writes the existing planning note and follows the existing quote route; existing editable notes are not overwritten.
* The storefront suppresses the decorative underline while a mega-menu or the mobile drawer is open; this underline previously painted across scrolling menu items.
* Product comparison uses one scrollport with an opaque sticky product header, pinned attribute column and pinned section labels. The corner cell has the highest table stacking level; headings and data share the very same table. On short viewports images are omitted from the sticky header to leave space for data, but the product names and existing quote/remove actions remain. The differences filter survives removing a product.
