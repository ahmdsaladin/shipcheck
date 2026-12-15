const COLOR = process.stdout.isTTY && !process.env.NO_COLOR;
const c = (code) => (s) => (COLOR ? `\u001b[${code}m${s}\u001b[0m` : s);
const red = c('31');
const yellow = c('33');
const blue = c('34');
const dim = c('2');
const bold = c('1');

const LABEL = { error: 'ERROR', warn: 'WARN ', info: 'NOTE ' };
const paint = { error: red, warn: yellow, info: blue };

export function summarize(findings) {
  return findings.reduce(
    (acc, f) => {
      acc[f.severity] = (acc[f.severity] || 0) + 1;
      return acc;
    },
    { error: 0, warn: 0, info: 0 }
  );
}

export function printConsole(findings, site, opts = {}) {
  const counts = summarize(findings);
  const lines = [];
  lines.push('');
  lines.push(`${bold('shipcheck')} ${dim('0.2.0')}  ${site.target}`);
  lines.push(
    dim(
      `${site.pages.length} page${site.pages.length === 1 ? '' : 's'}, ${site.styles.length} stylesheet${site.styles.length === 1 ? '' : 's'}, ${site.scripts.length} script${site.scripts.length === 1 ? '' : 's'}`
    )
  );
  for (const err of site.errors || []) lines.push(`${red('ERROR')} ${err}`);

  const order = { error: 0, warn: 1, info: 2 };
  const sorted = [...findings].sort((a, b) => order[a.severity] - order[b.severity] || a.page.localeCompare(b.page));

  // collapse the same finding repeated across pages, so site-wide gaps read once
  const groups = new Map();
  for (const f of sorted) {
    const key = `${f.severity}|${f.check}|${f.message}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(f);
  }
  const items = [...groups.values()].map((g) => ({ ...g[0], pages: [...new Set(g.map((x) => x.page))] }));
  items.sort(
    (a, b) => order[a.severity] - order[b.severity] || a.check.localeCompare(b.check) || a.pages[0].localeCompare(b.pages[0])
  );

  for (const f of items) {
    const head = `  ${paint[f.severity](LABEL[f.severity])} ${dim(f.check.padEnd(6))} ${f.message}`;
    if (f.pages.length > 2) {
      const shown = f.pages.slice(0, 4).join(', ');
      lines.push(`${head} ${dim(`(${f.pages.length} pages: ${shown}${f.pages.length > 4 ? ', …' : ''})`)}`);
      if (f.evidence) lines.push(`        ${dim('evidence:')} ${f.evidence}`);
      if (f.note) lines.push(`        ${dim('note:')} ${f.note}`);
      if (f.fix) lines.push(`        ${dim('fix:')} ${f.fix}`);
      continue;
    }
    for (const page of f.pages) {
      lines.push(`${head} ${dim(page)}`);
      if (f.evidence) lines.push(`        ${dim('evidence:')} ${f.evidence}`);
      if (f.note) lines.push(`        ${dim('note:')} ${f.note}`);
      if (f.fix) lines.push(`        ${dim('fix:')} ${f.fix}`);
    }
  }

  lines.push('');
  const parts = [];
  if (counts.error) parts.push(red(`${counts.error} error${counts.error === 1 ? '' : 's'}`));
  if (counts.warn) parts.push(yellow(`${counts.warn} warning${counts.warn === 1 ? '' : 's'}`));
  if (counts.info) parts.push(blue(`${counts.info} note${counts.info === 1 ? '' : 's'}`));
  lines.push(parts.length ? `Summary: ${parts.join(', ')}` : 'Summary: clean');
  lines.push('');
  process.stdout.write(lines.join('\n') + '\n');
  return counts;
}

export function toJson(findings, site) {
  return {
    tool: 'shipcheck',
    version: '0.2.0',
    target: site.target,
    mode: site.mode,
    pages: site.pages.map((p) => p.path),
    summary: summarize(findings),
    findings,
  };
}

const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

export function toHtml(findings, site) {
  const counts = summarize(findings);
  const order = { error: 0, warn: 1, info: 2 };
  const sorted = [...findings].sort((a, b) => order[a.severity] - order[b.severity] || a.page.localeCompare(b.page));
  const rows = sorted
    .map(
      (f) => `<tr class="${f.severity}">
      <td class="sev">${LABEL[f.severity].trim()}</td>
      <td class="page">${esc(f.page)}</td>
      <td class="check">${esc(f.check)}</td>
      <td class="msg">${esc(f.message)}${f.note ? `<div class="note">${esc(f.note)}</div>` : ''}${
        f.fix ? `<div class="fix">fix: ${esc(f.fix)}</div>` : ''
      }</td>
    </tr>`
    )
    .join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>shipcheck report</title>
<style>
  :root { --ink:#111; --paper:#fbfbf8; --rule:#dcdcd2; --red:#b3261e; --amber:#8a5a00; --blue:#1a4f8a; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--paper); color:var(--ink); font:15px/1.5 ui-sans-serif, -apple-system, "Segoe UI", Roboto, sans-serif; }
  header { padding:28px 32px 18px; border-bottom:2px solid var(--ink); }
  h1 { margin:0 0 6px; font-size:26px; letter-spacing:-.02em; }
  .sub { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size:12px; letter-spacing:.06em; text-transform:uppercase; color:#555; }
  .counts { display:flex; gap:18px; margin-top:14px; font-family: ui-monospace, Menlo, monospace; font-size:13px; }
  .counts b { font-size:20px; display:block; }
  table { width:100%; border-collapse:collapse; }
  td { vertical-align:top; padding:10px 12px; border-bottom:1px solid var(--rule); }
  td.sev { width:70px; font-family: ui-monospace, Menlo, monospace; font-size:11px; letter-spacing:.08em; }
  td.page { width:180px; font-family: ui-monospace, Menlo, monospace; font-size:12px; color:#444; }
  td.check { width:70px; color:#666; font-size:12px; }
  tr.error td.sev { color:var(--red); font-weight:700; }
  tr.warn td.sev { color:var(--amber); font-weight:700; }
  tr.info td.sev { color:var(--blue); }
  .note { color:var(--red); font-size:13px; margin-top:4px; }
  .fix { color:#555; font-size:13px; margin-top:2px; }
  footer { padding:16px 32px 40px; color:#666; font-size:12px; }
</style>
</head>
<body>
<header>
  <h1>shipcheck</h1>
  <div class="sub">${esc(site.target)} &middot; ${site.pages.length} page${site.pages.length === 1 ? '' : 's'}</div>
  <div class="counts">
    <div><b>${counts.error}</b>errors</div>
    <div><b>${counts.warn}</b>warnings</div>
    <div><b>${counts.info}</b>notes</div>
  </div>
</header>
<table>${rows}</table>
<footer>Form deliverability, RTL layout, fake 404s and broken links, checked before a site ships.</footer>
</body>
</html>`;
}
