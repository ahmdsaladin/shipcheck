# Changelog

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
