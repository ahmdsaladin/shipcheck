import * as cheerio from 'cheerio';

const RTL_LANGS = /^(ar|he|fa|ur|ps|sd|ug|yi)\b/i;
const SUCCESS_HINT = /(success|sent|thank|done|شكرا|تم الإرسال|تم الارسال)/i;
const ARABIC_FONTS = /(cairo|tajawal|almarai|noto\s*(kufi|naskh|sans\s*arabic)|ibm\s*plex\s*sans\s*arabic|rubik|amiri|dubai|thesansarabic|geeza|el\s*mesiri|system-ui)/i;

function finding(page, check, severity, message, extra = {}) {
  return { page, check, severity, message, ...extra };
}

export function runChecks(site, opts = {}) {
  const only = opts.only ? new Set(opts.only) : null;
  const on = (name) => !only || only.has(name);
  const findings = [];

  for (const page of site.pages) {
    const $ = cheerio.load(page.html);
    if (on('meta')) findings.push(...checkMeta(page, $));
    if (on('links')) findings.push(...checkLinks(page, $, site));
    if (on('images')) findings.push(...checkImages(page, $));
    if (on('forms')) findings.push(...checkForms(page, $, site));
    if (on('assets-refs')) findings.push(...checkAssetRefs(page, $, site));
    if (on('fonts')) findings.push(...checkFonts(page, $, site));
    if (on('rtl')) findings.push(...checkRtl(page, $, site));
    if (on('html')) findings.push(...checkHtml(page, $));
  }
  if (on('assets')) findings.push(...checkAssets(site));
  return findings;
}

function checkMeta(page, $) {
  const out = [];
  const title = ($('head title').first().text() || '').trim();
  if (!title) out.push(finding(page.path, 'meta', 'error', 'no <title>', { fix: 'Add a unique <title> of 10-60 characters.' }));
  else if (title.length < 10 || title.length > 65)
    out.push(finding(page.path, 'meta', 'warn', `title is ${title.length} characters`, { evidence: title, fix: 'Aim for 10-60 characters so it is not truncated in results.' }));

  const desc = ($('meta[name="description"]').attr('content') || '').trim();
  if (!desc) out.push(finding(page.path, 'meta', 'warn', 'no meta description', { fix: 'Add <meta name="description"> of 50-160 characters.' }));
  else if (desc.length < 50 || desc.length > 165)
    out.push(finding(page.path, 'meta', 'info', `description is ${desc.length} characters`, { evidence: desc.slice(0, 90) }));

  if (!$('meta[name="viewport"]').length)
    out.push(finding(page.path, 'meta', 'error', 'no viewport meta tag', { fix: 'Add <meta name="viewport" content="width=device-width, initial-scale=1">.' }));

  const lang = ($('html').attr('lang') || '').trim();
  if (!lang) out.push(finding(page.path, 'meta', 'warn', '<html> has no lang attribute', { fix: 'Add lang="en" or lang="ar" so screen readers and search engines know the language.' }));

  const h1 = $('h1').length;
  if (h1 === 0) out.push(finding(page.path, 'meta', 'warn', 'no <h1>', { fix: 'Give the page one top-level heading.' }));
  if (h1 > 1) out.push(finding(page.path, 'meta', 'info', `${h1} <h1> elements`, { fix: 'Keep one h1 per page; use h2 for the rest.' }));

  if (!$('link[rel="canonical"]').length) out.push(finding(page.path, 'meta', 'info', 'no canonical link'));
  if (!$('meta[property="og:image"]').length) out.push(finding(page.path, 'meta', 'info', 'no og:image, so shared links have no preview image'));
  const robots = ($('meta[name="robots"]').attr('content') || '').toLowerCase();
  if (robots.includes('noindex')) out.push(finding(page.path, 'meta', 'warn', 'page is noindex', { evidence: robots }));
  return out;
}

function checkLinks(page, $, site) {
  const out = [];
  const seen = new Set();
  $('a[href]').each((_, el) => {
    const href = ($(el).attr('href') || '').trim();
    if (!href || seen.has(href)) return;
    seen.add(href);
    if (/^(mailto|tel|javascript|data):/i.test(href)) return;
    if (href === '#') {
      out.push(finding(page.path, 'links', 'warn', 'link goes nowhere (href="#")', { evidence: ($(el).text() || '').trim().slice(0, 60) }));
      return;
    }
    let abs;
    try {
      abs = site.mode === 'dir' ? new URL(href, 'http://local' + page.path) : new URL(href, page.url);
    } catch {
      return;
    }
    const external = /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//');
    const internal = site.mode === 'dir' ? !external : abs.origin === site.origin;
    if (!internal) {
      if (site.mode === 'url' && site.origin.startsWith('https:') && abs.protocol === 'http:')
        out.push(finding(page.path, 'links', 'warn', 'insecure link from an https page', { evidence: abs.href }));
      return;
    }
    if (site.mode === 'dir') {
      if (!site.resolve(href, page.path))
        out.push(finding(page.path, 'links', 'error', 'link target does not exist', { evidence: href, fix: 'Fix the href or add the file.' }));
      return;
    }
    const status = site.urlStatus.get(abs.pathname);
    if (status && status !== 200 && status !== 301 && status !== 302)
      out.push(finding(page.path, 'links', 'error', `link returns ${status}`, { evidence: abs.href, fix: 'Fix the href or restore the target.' }));
    if (status === 0)
      out.push(finding(page.path, 'links', 'error', 'link could not be reached', { evidence: abs.href }));
  });
  return out;
}

function checkImages(page, $) {
  const out = [];
  $('img').each((_, el) => {
    const src = ($(el).attr('src') || '').trim();
    if ($(el).attr('alt') === undefined)
      out.push(finding(page.path, 'images', 'error', 'image has no alt attribute', { evidence: src.slice(0, 80), fix: 'Add alt text, or alt="" if the image is decorative.' }));
    if (!$(el).attr('width') || !$(el).attr('height'))
      out.push(finding(page.path, 'images', 'info', 'image has no width/height, so the layout can jump while loading', { evidence: src.slice(0, 80) }));
  });
  return out;
}

function inlineScriptText($) {
  return $('script:not([src])')
    .map((_, el) => $(el).contents().text())
    .get()
    .join('\n');
}


const DEMO_WORD = /\b(demo|preview build|design study|عرض تصميم)\b/i;
const NOTHING_SENT =
  /nothing (is|was|gets|has been) (transmitted|sent|stored|submitted)|nothing left the page|nothing leaves|no data (is|was|leaves|left)|not wired up|does not send|doesn'?t send|never leaves|لا يتم إرسال|لم يتم إرسال/i;

function hasHonestDemoNotice(jsCorpus, bodyText) {
  const sentences = (jsCorpus + '\n' + bodyText)
    .split(/[.!?\n\u061F]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  if (sentences.some((x) => DEMO_WORD.test(x) && NOTHING_SENT.test(x))) return true;
  // or the page's own script declares itself a demo outright ("This is a template demo.")
  return /(this|it) (is|'s) (a |an )?(template |design |static )?demo\b|template demo\b|demo only|preview build|design study/i.test(jsCorpus);
}

function checkForms(page, $, site) {
  const out = [];
  const jsCorpus = (site.scripts || []).map((s) => s.text).join('\n') + '\n' + inlineScriptText($);
  const pageHasSuccessState = $('[role="status"], [aria-live], [data-success], .success, .form-success, .thank-you, .thanks, .sent').length > 0;
  // a page that says out loud it is a demo, and says nothing was sent, is honest, not broken.
  // Both halves must land in the same sentence, so a stray "demo" in a footer cannot excuse a fake thank-you.
  const honestDemo = hasHonestDemoNotice(jsCorpus, $('body').text());

  $('form').each((i, form) => {
    const $form = $(form);
    const action = ($form.attr('action') || '').trim();
    const id = ($form.attr('id') || '').trim();
    const name = ($form.attr('name') || '').trim();
    const label = id ? `#${id}` : name ? `"${name}"` : `#${i + 1}`;
    const hasRealAction = action.length > 0 && !/^(#|javascript:)/i.test(action);

    const handlerSelectors = [
      id ? `getElementById\\(\\s*['"]${id}['"]\\s*\\)` : null,
      id ? `querySelector(All)?\\(\\s*['"]#${id}['"]` : null,
      name ? `querySelector(All)?\\(\\s*['"]form\\[name=['"]?${name}` : null,
      `document\\.forms`,
      `querySelector(All)?\\(\\s*['"]form`,
      `addEventListener\\(\\s*['"]submit`,
    ].filter(Boolean);
    const handlerFound = handlerSelectors.some((p) => new RegExp(p).test(jsCorpus));

    const transports = [
      /fetch\s*\(/,
      /XMLHttpRequest/,
      /sendBeacon\s*\(/,
      /mailto:/,
      /action\s*=\s*['"]https?:/,
    ];
    let transportFound = transports.some((re) => re.test(jsCorpus));
    // a bare .submit() only sends somewhere if the form has a real action
    if (!transportFound && hasRealAction && /\.submit\s*\(\s*\)/.test(jsCorpus)) transportFound = true;

    if (hasRealAction) {
      out.push(finding(page.path, 'forms', 'info', `form ${label} posts to ${action}`, { evidence: action }));
    } else if (handlerFound && transportFound) {
      out.push(finding(page.path, 'forms', 'info', `form ${label} submits from script`, {}));
    } else if (handlerFound && !transportFound) {
      out.push(
        finding(page.path, 'forms', honestDemo ? 'info' : 'error', `form ${label} has a script handler but nothing sends the data${honestDemo ? ' (the page says it is a demo)' : ''}`, {
          evidence: 'no fetch, XMLHttpRequest, sendBeacon or mailto found',
          fix: 'Point action at a real endpoint, or POST the fields from the handler.',
          note: pageHasSuccessState
            ? 'the page also shows a success or thank-you state, so a visitor is told it worked when nothing was sent'
            : undefined,
        })
      );
    } else {
      out.push(
        finding(page.path, 'forms', honestDemo ? 'info' : 'error', `form ${label} cannot submit: no action and no script handles it${honestDemo ? ' (the page says it is a demo)' : ''}`, {
          fix: 'Add action="https://…" or a submit handler that posts the data.',
          note: pageHasSuccessState ? 'the page also shows a success state, so a visitor is told it worked when nothing was sent' : undefined,
        })
      );
    }

    $form.find('input, select, textarea').each((_, field) => {
      const $f = $(field);
      const type = ($f.attr('type') || '').toLowerCase();
      if (['submit', 'button', 'reset', 'image'].includes(type)) return;
      if (!$f.attr('name') && !$f.attr('id'))
        out.push(finding(page.path, 'forms', 'error', `field "${$f.attr('placeholder') || type || 'unnamed'}" has no name, so its value is never submitted`, {}));
      const fid = $f.attr('id');
      const labelled =
        (fid && $(`label[for="${fid}"]`).length > 0) ||
        $f.attr('aria-label') ||
        $f.attr('aria-labelledby') ||
        $f.parents('label').length > 0;
      if (!labelled)
        out.push(finding(page.path, 'forms', 'warn', `field "${$f.attr('name') || $f.attr('placeholder') || type}" has no label`, { fix: 'Add a <label for>, aria-label, or wrap it in a label.' }));
    });
  });
  return out;
}


const GENERIC_FONTS = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[a-z-]+|-apple-system|blinkmacsystemfont|inherit|initial|unset|revert)$/i;
const SYSTEM_FONTS = /^(segoe ui|segoe ui symbol|segoe ui emoji|helvetica|helvetica neue|arial|arial black|times|times new roman|georgia|tahoma|verdana|courier|courier new|lucida console|lucida sans unicode|menlo|monaco|consolas|sfmono-regular|sf pro|liberation mono|liberation sans|liberation serif|dejavu sans|dejavu serif|roboto|noto sans|noto serif|noto color emoji|inter|emoji|apple color emoji|calibri|cambria|candara|trebuchet ms|century gothic|palatino|book antiqua|baskerville|futura|gill sans|optima|didot|comic sans ms|impact)$/i;

function collectFamilies(cssText) {
  const families = new Set();
  for (const decl of cssText.match(/font-family\s*:\s*([^;}]+)/gi) || []) {
    const list = decl.replace(/font-family\s*:\s*/i, '');
    for (const raw of list.split(',')) {
      const name = raw.trim().replace(/^["']|["']$/g, '').trim();
      if (!name || GENERIC_FONTS.test(name) || name.startsWith('var(') || name.includes('{{')) continue;
      families.add(name);
    }
  }
  return families;
}

function declaredFaces(cssText) {
  const faces = new Set();
  for (const block of cssText.match(/@font-face\s*{[^}]*}/gi) || []) {
    const m = block.match(/font-family\s*:\s*["']?([^;"'}]+)/i);
    if (m) faces.add(m[1].trim().toLowerCase());
  }
  return faces;
}

function checkFonts(page, $, site) {
  const out = [];
  const cssText = [...site.styles.map((s) => s.text), ...$('style').map((_, el) => $(el).contents().text()).get()].join('\n');
  if (!cssText.trim()) return out;

  const faces = declaredFaces(cssText);
  const families = collectFamilies(cssText);

  // families a hosted stylesheet is expected to bring in
  const hosted = $('link[href*="fonts.googleapis.com"]').map((_, el) => $(el).attr('href')).get().join(' ').toLowerCase();
  const hostedHas = (name) => {
    const key = name.toLowerCase().replace(/\s+/g, '+');
    const plain = name.toLowerCase();
    return hosted.includes(key) || hosted.includes(plain);
  };

  for (const name of families) {
    const lower = name.toLowerCase();
    if (faces.has(lower) || SYSTEM_FONTS.test(name) || hostedHas(name)) continue;
    out.push(
      finding(page.path, 'fonts', 'warn', `font family "${name}" is asked for but not provided`, {
        fix: 'Add an @font-face for it, link the stylesheet that provides it, or remove it from the stack so the browser falls back on purpose.',
      })
    );
  }
  return out;
}

function checkAssetRefs(page, $, site) {
  const out = [];
  const seen = new Set();

  const verify = (raw, kind) => {
    if (!raw || seen.has(kind + raw)) return;
    seen.add(kind + raw);
    if (/^(data:|mailto:|tel:|javascript:|#)/i.test(raw)) return;
    const external = /^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith('//');
    if (external) return;
    let abs;
    try {
      abs = site.mode === 'dir' ? new URL(raw, 'http://local' + page.path).pathname : new URL(raw, page.url).pathname;
    } catch {
      return;
    }
    const ok = site.mode === 'dir' ? site.files.has(abs) || site.files.has(abs.replace(/\/$/, '')) : (site.urlStatus.get(abs) ?? 200) === 200;
    if (!ok) out.push(finding(page.path, 'assets-refs', 'error', `${kind} points at a file that is not in the build`, { evidence: raw, fix: 'Ship the file or fix the path; resolve it relative to this page.' }));
  };

  $('link[rel~="stylesheet"][href]').each((_, el) => verify($(el).attr('href'), 'stylesheet'));
  $('link[rel~="icon"][href]').each((_, el) => verify($(el).attr('href'), 'favicon'));
  $('script[src]').each((_, el) => verify($(el).attr('src'), 'script'));
  $('img[src]').each((_, el) => verify($(el).attr('src'), 'image'));
  $('source[src], video[src], audio[src]').each((_, el) => verify($(el).attr('src'), 'media'));
  $('use[href], use[xlink\\:href]').each((_, el) => verify($(el).attr('href') || $(el).attr('xlink:href'), 'svg reference'));

  // url() inside every stylesheet, resolved against the stylesheet that declares it
  for (const style of site.styles) {
    const base = site.mode === 'dir' ? style.url : style.url;
    for (const m of style.text.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/gi)) {
      const raw = m[1].trim();
      if (/^(data:|#|%23)/i.test(raw)) continue;
      if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith('//')) continue;
      let abs;
      try {
        abs = site.mode === 'dir' ? new URL(raw, 'http://local' + base).pathname : new URL(raw, style.url).pathname;
      } catch {
        continue;
      }
      const key = 'css:' + abs;
      if (seen.has(key)) continue;
      seen.add(key);
      const ok = site.mode === 'dir' ? site.files.has(abs) : (site.urlStatus.get(abs) ?? 200) === 200;
      if (!ok)
        out.push(
          finding(page.path, 'assets-refs', 'error', 'a stylesheet references a file that is not in the build', {
            evidence: `${raw} (from ${base})`,
            fix: 'Ship the font or image, or remove the reference.',
          })
        );
    }
  }
  return out;
}

function checkRtl(page, $, site) {
  const out = [];
  const lang = ($('html').attr('lang') || '').trim();
  const dir = ($('html').attr('dir') || $('body').attr('dir') || '').trim().toLowerCase();
  const isRtl = dir === 'rtl' || RTL_LANGS.test(lang);
  if (!isRtl) return out;

  if (!dir) out.push(finding(page.path, 'rtl', 'warn', 'right-to-left language without dir="rtl"', { fix: 'Add dir="rtl" to <html>.' }));

  const cssCorpus = [
    ...site.styles.map((s) => s.text),
    ...$('style').map((_, el) => $(el).contents().text()).get(),
    ...$('[style]').map((_, el) => $(el).attr('style')).get(),
  ].join('\n');

  const patterns = [
    [/margin-(left|right)\s*:/g, 'margin-inline-start / margin-inline-end'],
    [/padding-(left|right)\s*:/g, 'padding-inline-start / padding-inline-end'],
    [/border-(left|right)\s*:/g, 'border-inline-start / border-inline-end'],
    [/text-align\s*:\s*(left|right)/g, 'text-align: start / end'],
    [/float\s*:\s*(left|right)/g, 'float: inline-start / inline-end'],
    [/(^|[;{\s])(left|right)\s*:/g, 'inset-inline-start / inset-inline-end'],
  ];
  let physical = 0;
  const examples = [];
  for (const [re, suggestion] of patterns) {
    const matches = cssCorpus.match(re) || [];
    if (matches.length) {
      physical += matches.length;
      if (examples.length < 3) examples.push(`${matches[0].trim()} -> ${suggestion}`);
    }
  }
  if (physical > 0)
    out.push(
      finding(page.path, 'rtl', 'warn', `${physical} physical-direction CSS rule${physical === 1 ? '' : 's'} in an RTL page`, {
        evidence: examples.join('; '),
        fix: 'Use logical properties so the layout mirrors without overrides.',
      })
    );

  if (cssCorpus.trim() && !ARABIC_FONTS.test(cssCorpus))
    out.push(finding(page.path, 'rtl', 'info', 'no Arabic-capable font in the font stack', { fix: 'Include an Arabic face (Cairo, IBM Plex Sans Arabic, Noto Kufi) before the Latin fallbacks.' }));

  return out;
}

function checkHtml(page, $) {
  const out = [];
  const ids = new Map();
  $('[id]').each((_, el) => {
    const id = $(el).attr('id');
    ids.set(id, (ids.get(id) || 0) + 1);
  });
  for (const [id, count] of ids) {
    if (count > 1) out.push(finding(page.path, 'html', 'warn', `duplicate id "${id}" (${count} times)`, { fix: 'IDs must be unique; use classes for styling.' }));
  }
  return out;
}

function checkAssets(site) {
  const out = [];
  const page = '/';
  if (site.mode === 'url') {
    if (!site.assets.robots) out.push(finding(page, 'assets', 'info', 'no robots.txt'));
    if (!site.assets.sitemap) out.push(finding(page, 'assets', 'info', 'no sitemap.xml'));
    const status = site.assets.notFoundStatus;
    if (status === 200 && site.assets.notFoundServesHome)
      out.push(finding(page, 'assets', 'error', 'a missing URL returns 200, so every broken link looks like a real page', { fix: 'Serve a real 404 status with your error page.' }));
    else if (status && status !== 404)
      out.push(finding(page, 'assets', 'error', `a missing URL returns ${status} instead of 404`, {}));
  } else {
    if (!site.assets.robots) out.push(finding(page, 'assets', 'info', 'no robots.txt'));
    if (!site.assets.sitemap) out.push(finding(page, 'assets', 'info', 'no sitemap.xml'));
  }
  const first = site.pages[0];
  if (first) {
    const $ = cheerio.load(first.html);
    if (!$('link[rel~="icon"]').length) out.push(finding(first.path, 'assets', 'info', 'no favicon link'));
  }
  return out;
}
