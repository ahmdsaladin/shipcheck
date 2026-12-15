# Changelog

## 0.2.1

- `forms`: the "the page says it is a demo" allowance now matches the way templates actually say it. It needs the demo word and a nothing-was-sent phrase in the same sentence, or an outright self-declaration in the page's own script ("This is a template demo."), so a stray "demo" in a footer still cannot excuse a form that fakes a thank-you. Six honest, live template builds were being failed by the old detector, which is how a gate gets ignored.
- 12 tests, including a fixture built from the compound notice ("This is a template demo. Connect your form endpoint…") that the old detector missed.


## 0.2.0

- New `assets-refs` check: every stylesheet, script, image, favicon, media file and `url()` inside a stylesheet must resolve, relative to the file that references it, to something in the build. This is the class of fault that passes a screenshot, a link check and an eyeball, and only shows up as a 404 in a server log.
- New `fonts` check: a font family a page asks for must be provided by an `@font-face`, a hosted stylesheet, or be a system face. A missing face fails silently as a fallback, so it is a warning, not an error.
- 11 tests, including a fixture whose stylesheet points at a font that is not in the build.


## 0.1.0

First release.

- `forms`: detects forms that cannot deliver (no action, no transport, handler without a request), fields without `name`, inputs without labels, and calls out a success state shown by a form that sends nothing. A form that states it is a demo is a note, not an error.
- `rtl`: `dir` and `lang` for right-to-left pages, physical CSS properties that break mirroring, Arabic-capable font stacks.
- `links`: internal links that 404, `href="#"`, insecure links from https pages.
- `assets`: soft 404s (a missing URL answering 200), `robots.txt`, `sitemap.xml`, favicon.
- `meta`: title, description, viewport, `lang`, `h1`, canonical, `og:image`, noindex.
- `images`: missing `alt`, missing dimensions.
- `html`: duplicate ids.
- `--render` for JavaScript-built sites, `--json`, `--html`, `--only`, `--max-pages`.
