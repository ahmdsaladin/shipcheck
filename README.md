# shipcheck

[![ci](https://github.com/ahmdsaladin/shipcheck/actions/workflows/ci.yml/badge.svg)](https://github.com/ahmdsaladin/shipcheck/actions/workflows/ci.yml) [![license](https://img.shields.io/badge/license-MIT-1b1a17)](LICENSE) ![node](https://img.shields.io/badge/node-20%2B-1b1a17)

**Pre-ship checks for static sites.** It answers the questions a site can fail silently on:

- Can every form actually deliver the data it collects?
- Does a missing URL return a real 404, or a page that says 200?
- Do right-to-left pages mirror properly, or are they held together with `margin-left` overrides?
- Do the internal links, images and meta tags hold up?

[**See a sample report ->**](https://ahmdsaladin.github.io/shipcheck/) · [Install](#install) · [What it checks](#what-it-checks) · [How it differs from the tools you already have](#how-it-differs-from-the-tools-you-already-have)

```bash
npx shipcheck https://example.com
```

```
shipcheck 0.1.0  https://kavra-freight.surge.sh/
11 pages, 1 stylesheet, 1 script

  ERROR forms  form #1 has a script handler but nothing sends the data /quote/
        evidence: no fetch, XMLHttpRequest, sendBeacon or mailto found
        note: the page also shows a success or thank-you state, so a visitor is told it worked when nothing was sent
        fix: Point action at a real endpoint, or POST the fields from the handler.

Summary: 2 errors, 1 warning, 14 notes
```

Exit code is 1 when there is an error, so it can gate a release or a client handover.

![shipcheck report](screenshots/report.png)

*The HTML report (`--html`), run against the fixture that reproduces the defect: a form that validates, says thank you, and sends nothing.*

## What it checks

| Check | What it catches |
| --- | --- |
| `forms` | A form with no `action` and no script that sends anything. A handler that validates and shows "Thank you" but never POSTs. Fields with no `name`. Inputs with no label. |
| `assets-refs` | A stylesheet, script, image, favicon, media file or `url()` inside a stylesheet that points at a file missing from the build, resolved relative to the file that references it. This is the fault that ships most often: a font path that works on one route and 404s on another. |
| `fonts` | A `font-family` a page asks for that nothing provides: no `@font-face`, no hosted stylesheet carrying it, not a system face. A missing face does not 404; it silently falls back, which is worse. |
| `rtl` | Arabic, Hebrew, Persian or Urdu pages without `dir`, and physical CSS (`margin-left`, `text-align: left`, `left:`) that breaks when the layout mirrors. Missing Arabic-capable fonts. |
| `links` | Internal links that 404, `href="#"` dead ends, insecure `http://` links from an https page. |
| `assets` | A missing URL that answers 200 (a soft 404, the most common way a site hides its own broken links), missing `robots.txt`, `sitemap.xml`, favicon. |
| `meta` | Missing title, description, viewport, `lang`, `h1`; noindex; missing canonical and `og:image`. |
| `images` | Images with no `alt`, and no `width`/`height` so the layout jumps while loading. |
| `html` | Duplicate `id` attributes. |

A form that states out loud that it is a demo ("design study: nothing is transmitted") is reported as a note, not an error. Honest demos are allowed to be demos.

## What it does not do

- It reads the HTML the server sends. On a site built entirely by JavaScript, run `--render` to render each page in headless Chrome first.
- `assets-refs` verifies against a folder of built files completely; against a live URL it only checks the assets it already fetched, because it does not spider every image.
- External links are not fetched by default, so it stays fast and does not hammer other people's servers.
- The RTL check is a heuristic over CSS text. It finds physical properties; it cannot tell you a specific component looks wrong. Look at the page.
- The form check is static analysis of the page and its scripts. It proves a form *can* send somewhere, not that the endpoint works. Send yourself a test submission before you call a form done.
- No visual regression, no performance budget, no accessibility audit beyond alt text, labels and `lang`.

## Install

```bash
npx shipcheck <url|dir>        # no install
npm i -g shipcheck             # or global
```

## Usage

```bash
# a live site
shipcheck https://example.com

# a folder of built HTML
shipcheck ./dist

# only the checks you care about
shipcheck ./dist --only forms,rtl

# machine-readable, for CI
shipcheck https://example.com --json

# a shareable HTML report
shipcheck https://example.com --html report.html

# JavaScript-built sites
shipcheck https://example.com --render
```

| Option | Default | Meaning |
| --- | --- | --- |
| `--only <list>` | all | Comma-separated checks: `forms,assets-refs,fonts,rtl,links,assets,meta,images,html` |
| `--max-pages <n>` | 25 | How many pages to crawl |
| `--render` | off | Render each page in headless Chrome before checking (needs Chrome installed) |
| `--json` | off | Print one JSON object |
| `--html <file>` | off | Write an HTML report |
| `--quiet` | off | One summary line |

Set `SHIPCHECK_CHROME` if Chrome is not at `google-chrome`.

## In CI

```yaml
- run: npx shipcheck ./dist
```

A non-zero exit fails the job. That is the point: a form that cannot send is a release blocker, not a style note.

## How it differs from the tools you already have

- [lychee](https://github.com/lycheeverse/lychee) is a fast link checker: broken URLs and mail addresses. It does not look at forms or CSS direction.
- [html-proofer](https://github.com/gjtorikian/html-proofer) validates rendered HTML: links, images, alt text, favicon. Same gap.
- [Lighthouse](https://developer.chrome.com/docs/lighthouse/overview) audits performance, accessibility, SEO and best practices in a real browser. It does not ask whether a form can deliver, and it has no RTL check.

shipcheck adds the three things those leave out: whether a form can actually send, whether a missing URL returns a real 404, and whether a right-to-left layout uses logical properties. If you already run the others, run this for those checks; it is not a replacement for a performance or accessibility audit.

## Why these checks

The first check is here because it happened: two live sites, a freight forwarder's quote page and a dental clinic's booking page, both validated their form, showed a success state, and sent nothing. Both looked finished. That is the defect class this tool exists for.

The other checks cover the same kind of failure, where a page looks right and behaves wrong: a soft 404 that makes every broken link look healthy to a crawler, and physical CSS that mirrors badly the moment a page is read right to left.

None of it is visible in a screenshot. All of it is visible in a diff.

## Development

```bash
npm install
npm test
```

Tests use fixtures under `test/fixtures` plus a local HTTP server, so they cover both a folder and a live site, including the soft-404 case.

## License

MIT.
