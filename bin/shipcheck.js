#!/usr/bin/env node
import { writeFile } from 'node:fs/promises';
import { loadSite } from '../lib/loader.js';
import { runChecks } from '../lib/checks.js';
import { printConsole, toJson, toHtml, summarize } from '../lib/report.js';

const HELP = `shipcheck 0.2.0 - pre-ship checks for static sites

Usage
  shipcheck <url|dir> [options]

Checks
  forms   can every form actually deliver? (action, fetch, XHR, sendBeacon, mailto)
  assets-refs  every stylesheet, script, image and CSS url() resolves relative to the file that references it
  fonts   every font family a page asks for is provided (@font-face, hosted stylesheet, or a system face)
  rtl     right-to-left pages: dir, logical properties, Arabic fonts
  links   internal links resolve; no dead href="#"; no insecure links from https
  assets  real 404 status, robots.txt, sitemap.xml, favicon
  meta    title, description, viewport, lang, h1, canonical, og:image, noindex
  images  alt text, width/height
  html    duplicate ids

Options
  --only <list>      comma-separated checks to run, e.g. forms,rtl
  --max-pages <n>    crawl at most n pages (default 25)
  --render           render pages in headless Chrome first (for JS-built sites)
  --json             machine-readable output
  --html <file>      write an HTML report
  --quiet            only print the summary
  --version
  --help

Exit code is 1 when any error is found, so it can gate a release.
`;

function parseArgs(argv) {
  const opts = { maxPages: 25 };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--version') opts.version = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--render') opts.render = true;
    else if (arg === '--quiet') opts.quiet = true;
    else if (arg === '--html') opts.html = argv[++i];
    else if (arg === '--only') opts.only = argv[++i];
    else if (arg === '--max-pages') opts.maxPages = Number(argv[++i]) || 25;
    else if (arg.startsWith('--')) {
      process.stderr.write(`unknown option ${arg}\n`);
      process.exit(2);
    } else positional.push(arg);
  }
  opts.target = positional[0];
  if (opts.only) opts.only = opts.only.split(',').map((s) => s.trim()).filter(Boolean);
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write(HELP);
    return 0;
  }
  if (opts.version) {
    process.stdout.write('0.2.0\n');
    return 0;
  }
  if (!opts.target) {
    process.stderr.write('give a URL or a directory\n\n' + HELP);
    return 2;
  }

  const site = await loadSite(opts.target, opts);
  const findings = runChecks(site, opts);
  const counts = summarize(findings);

  if (opts.json) {
    process.stdout.write(JSON.stringify(toJson(findings, site), null, 2) + '\n');
  } else if (opts.quiet) {
    process.stdout.write(
      `${site.target}: ${counts.error} errors, ${counts.warn} warnings, ${counts.info} notes\n`
    );
  } else {
    printConsole(findings, site, opts);
  }

  if (opts.html) {
    await writeFile(opts.html, toHtml(findings, site), 'utf8');
    if (!opts.json) process.stdout.write(`HTML report: ${opts.html}\n`);
  }

  return counts.error > 0 ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    process.stderr.write(`shipcheck failed: ${err && err.stack ? err.stack : err}\n`);
    process.exit(2);
  }
);
