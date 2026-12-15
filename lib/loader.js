import { readFile, readdir, stat } from 'node:fs/promises';
import { join, relative, extname, sep } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as cheerio from 'cheerio';

const execFileAsync = promisify(execFile);
const UA = 'shipcheck/0.1 (+https://github.com/shipcheck/shipcheck)';

const HTML_EXT = new Set(['.html', '.htm']);

function normalizePath(p) {
  if (!p) return '/';
  let out = p.split('#')[0].split('?')[0];
  if (!out.startsWith('/')) out = '/' + out;
  if (out !== '/' && !out.endsWith('/') && !extname(out)) out += '/';
  return out;
}

async function fetchText(url, opts = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeout ?? 20000);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,text/css,text/javascript,*/*' },
    });
    const body = await res.text();
    return { status: res.status, body, finalUrl: res.url, contentType: res.headers.get('content-type') || '' };
  } catch (err) {
    return { status: 0, body: '', finalUrl: url, error: String(err && err.message ? err.message : err), contentType: '' };
  } finally {
    clearTimeout(timer);
  }
}

async function renderWithChrome(url, opts = {}) {
  const bin = opts.chromePath || process.env.SHIPCHECK_CHROME || 'google-chrome';
  try {
    const { stdout } = await execFileAsync(
      bin,
      ['--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--virtual-time-budget=6000', '--dump-dom', url],
      { maxBuffer: 32 * 1024 * 1024, timeout: opts.renderTimeout ?? 30000 }
    );
    return { status: 200, body: stdout, finalUrl: url, contentType: 'text/html' };
  } catch (err) {
    return { status: 0, body: '', finalUrl: url, error: `render failed: ${err.message}`, contentType: '' };
  }
}

async function walk(root) {
  const out = [];
  async function visit(dir) {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name.startsWith('.')) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) await visit(full);
      else out.push(full);
    }
  }
  await visit(root);
  return out;
}

export async function loadSite(target, opts = {}) {
  const isUrl = /^https?:\/\//i.test(target);
  if (isUrl) return loadUrl(target, opts);
  return loadDir(target, opts);
}

async function loadUrl(target, opts) {
  const maxPages = opts.maxPages ?? 25;
  const base = new URL(target);
  const origin = base.origin;
  const seen = new Set();
  const queue = [normalizePath(base.pathname)];
  const pages = [];
  const urlStatus = new Map();
  const scripts = [];
  const styles = [];
  const scriptSeen = new Set();
  const styleSeen = new Set();
  const errors = [];

  while (queue.length && pages.length < maxPages) {
    const path = queue.shift();
    if (seen.has(path)) continue;
    seen.add(path);
    const url = origin + path;
    const res = opts.render ? await renderWithChrome(url, opts) : await fetchText(url, opts);
    urlStatus.set(path, res.status);
    if (res.status !== 200) {
      if (pages.length === 0) errors.push(`could not load ${url} (status ${res.status}${res.error ? ': ' + res.error : ''})`);
      continue;
    }
    const $ = cheerio.load(res.body);
    pages.push({ url, path, status: res.status, html: res.body });

    // collect css + js referenced by this page
    const cssHrefs = [];
    $('link[rel="stylesheet"][href]').each((_, el) => cssHrefs.push($(el).attr('href')));
    const jsSrcs = [];
    $('script[src]').each((_, el) => jsSrcs.push($(el).attr('src')));

    for (const href of cssHrefs) {
      const abs = new URL(href, url);
      if (abs.origin !== origin || styleSeen.has(abs.pathname)) continue;
      styleSeen.add(abs.pathname);
      const r = await fetchText(abs.href, opts);
      if (r.status === 200) styles.push({ url: abs.href, text: r.body });
    }
    for (const src of jsSrcs) {
      const abs = new URL(src, url);
      if (abs.origin !== origin || scriptSeen.has(abs.pathname)) continue;
      scriptSeen.add(abs.pathname);
      const r = await fetchText(abs.href, opts);
      if (r.status === 200) scripts.push({ url: abs.href, text: r.body });
    }

    // crawl internal links
    $('a[href]').each((_, el) => {
      const href = $(el).attr('href');
      if (!href || href.startsWith('#') || /^(mailto|tel|javascript|data):/i.test(href)) return;
      let abs;
      try { abs = new URL(href, url); } catch { return; }
      if (abs.origin !== origin) return;
      if (extname(abs.pathname) && !HTML_EXT.has(extname(abs.pathname))) {
        // record non-page assets for link checking
        if (!urlStatus.has(abs.pathname)) urlStatus.set(abs.pathname, null);
        return;
      }
      const p = normalizePath(abs.pathname);
      if (!seen.has(p)) queue.push(p);
    });
  }

  // resolve any link statuses we have not fetched yet (assets, deeper links)
  const pending = [...urlStatus.entries()].filter(([, v]) => v === null).map(([k]) => k);
  await Promise.all(
    pending.slice(0, 60).map(async (path) => {
      const r = await fetchText(origin + path, opts);
      urlStatus.set(path, r.status);
    })
  );

  // site-level assets
  const robots = await fetchText(origin + '/robots.txt', opts);
  const sitemap = await fetchText(origin + '/sitemap.xml', opts);
  const probePath = `/shipcheck-missing-${Math.random().toString(36).slice(2, 8)}/`;
  const notFound = await fetchText(origin + probePath, opts);

  return {
    mode: 'url',
    target,
    origin,
    root: origin,
    pages,
    urlStatus,
    scripts,
    styles,
    errors,
    assets: {
      robots: robots.status === 200,
      sitemap: sitemap.status === 200,
      notFoundStatus: notFound.status,
      notFoundServesHome: notFound.status === 200 && notFound.body.length > 0,
    },
  };
}

async function loadDir(target, opts) {
  const maxPages = opts.maxPages ?? 25;
  const files = await walk(target);
  const byPath = new Map();
  for (const f of files) {
    const rel = '/' + relative(target, f).split(sep).join('/');
    byPath.set(rel, f);
  }
  const pages = [];
  for (const [rel, full] of byPath) {
    if (pages.length >= maxPages) break;
    if (!HTML_EXT.has(extname(rel))) continue;
    const html = await readFile(full, 'utf8');
    const path = rel.endsWith('/index.html') ? rel.slice(0, -'index.html'.length) : rel;
    pages.push({ url: path, path, status: 200, html, file: full });
  }
  const scripts = [];
  const styles = [];
  for (const page of pages) {
    const $ = cheerio.load(page.html);
    $('script[src]').each((_, el) => {
      const rel = new URL($(el).attr('src'), 'http://local' + page.path).pathname;
      const f = byPath.get(rel);
      if (f) scripts.push({ url: rel, text: '' , file: f });
    });
    $('link[rel="stylesheet"][href]').each((_, el) => {
      const rel = new URL($(el).attr('href'), 'http://local' + page.path).pathname;
      const f = byPath.get(rel);
      if (f) styles.push({ url: rel, text: '', file: f });
    });
  }
  for (const s of scripts) if (s.file) s.text = await readFile(s.file, 'utf8');
  for (const s of styles) if (s.file) s.text = await readFile(s.file, 'utf8');

  const resolve = (href, fromPath) => {
    const rel = new URL(href, 'http://local' + fromPath).pathname;
    if (byPath.has(rel)) return true;
    if (byPath.has(rel.replace(/\/$/, '/index.html'))) return true;
    if (byPath.has(rel + 'index.html')) return true;
    if (byPath.has(rel + '.html')) return true;
    return false;
  };

  return {
    mode: 'dir',
    target,
    origin: null,
    root: target,
    pages,
    urlStatus: new Map(),
    scripts,
    styles,
    errors: [],
    files: byPath,
    resolve,
    assets: { robots: byPath.has('/robots.txt'), sitemap: byPath.has('/sitemap.xml'), notFoundStatus: null, notFoundServesHome: false },
  };
}
