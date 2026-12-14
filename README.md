# customcleanersbaytown.com

Website for Custom Cleaners of Baytown, built with [Astro](https://astro.build) and published to GitHub Pages
by `.github/workflows/deploy.yml` whenever `main` changes.

## Common edits

| To change | Edit |
| --- | --- |
| Store hours, holiday hours | `hours.json` (every page, the open/closed badge and Google schema follow it) |
| Holiday / announcement banner | `public/announcements.js` |
| Monthly website coupon | `src/data/coupons.ts` (cards show and hide themselves by date) |
| Phones, addresses, map and review links | `src/data/business.ts` |
| Home page | `src/pages/index.astro` |
| Any other page's text | `src/fragments/<page-name>/main.html` (title and description in `head.html`) |
| Colors and fonts | top of `src/styles/global.css` |

Yearly closures (Jan 1, Memorial Day, Jul 4, Labor Day, Dec 25) are rules in `src/scripts/status.template.js`.

## Run locally

```
npm install
npm run dev      # preview at http://localhost:4321
npm run build    # output in dist/
```

Every old URL (for example `/garth-rd.html`, `/review.html`, `/reviews.html`) is still built at the same path.
`worker/` is the separate Cloudflare Worker for gown kit orders and is not part of the site build.
