import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const execFileAsync = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const cli = join(root, 'bin', 'shipcheck.js');
const fixture = (name) => join(root, 'test', 'fixtures', name);

async function run(args) {
  try {
    const { stdout } = await execFileAsync(process.execPath, [cli, ...args], { cwd: root });
    return { code: 0, out: stdout };
  } catch (err) {
    return { code: err.code ?? 1, out: err.stdout || '' };
  }
}

async function runJson(args) {
  const res = await run([...args, '--json']);
  return { code: res.code, report: JSON.parse(res.out) };
}

test('a complete site passes with no errors', async () => {
  const { code, report } = await runJson([fixture('good')]);
  assert.equal(report.summary.error, 0, JSON.stringify(report.findings.filter((f) => f.severity === 'error'), null, 2));
  assert.equal(code, 0);
});

test('a form that validates but never sends is an error, and the success state is called out', async () => {
  const { code, report } = await runJson([fixture('bad-form')]);
  assert.equal(code, 1);
  const formErrors = report.findings.filter((f) => f.check === 'forms' && f.severity === 'error');
  assert.equal(formErrors.length, 1, JSON.stringify(report.findings, null, 2));
  assert.match(formErrors[0].message, /nothing sends the data/);
  assert.match(formErrors[0].note || '', /told it worked/);
});

test('a form with a real action is not flagged', async () => {
  const { report } = await runJson([fixture('good')]);
  const formFindings = report.findings.filter((f) => f.check === 'forms');
  assert.ok(formFindings.every((f) => f.severity !== 'error'), JSON.stringify(formFindings));
  assert.ok(formFindings.some((f) => /posts to/.test(f.message)));
});

test('RTL pages get physical-direction and font findings', async () => {
  const { report } = await runJson([fixture('rtl')]);
  const rtl = report.findings.filter((f) => f.check === 'rtl');
  assert.ok(rtl.some((f) => f.severity === 'warn' && /physical-direction/.test(f.message)), JSON.stringify(rtl));
  assert.ok(rtl.some((f) => /Arabic-capable font/.test(f.message)), JSON.stringify(rtl));
});

test('broken internal links and dead anchors are reported', async () => {
  const { code, report } = await runJson([fixture('broken-link')]);
  assert.equal(code, 1);
  const linkFindings = report.findings.filter((f) => f.check === 'links');
  assert.ok(linkFindings.some((f) => f.severity === 'error' && /does not exist/.test(f.message)), JSON.stringify(linkFindings));
  assert.ok(linkFindings.some((f) => /goes nowhere/.test(f.message)), JSON.stringify(linkFindings));
});

function serve(handler) {
  return new Promise((resolve) => {
    const server = createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

test('a site that answers 200 for every URL is reported as a soft 404', async () => {
  const html = await readFile(join(fixture('good'), 'index.html'), 'utf8');
  const server = await serve((req, res) => {
    if (req.url === '/styles.css') {
      res.writeHead(200, { 'content-type': 'text/css' });
      return res.end('body{}');
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(html);
  });
  const { port } = server.address();
  try {
    const { report } = await runJson([`http://127.0.0.1:${port}/`]);
    const assets = report.findings.filter((f) => f.check === 'assets' && f.severity === 'error');
    assert.ok(assets.some((f) => /returns 200/.test(f.message)), JSON.stringify(report.findings, null, 2));
  } finally {
    server.close();
  }
});

test('a site with a real 404 is not flagged, and the form defect is caught over HTTP too', async () => {
  const html = await readFile(join(fixture('bad-form'), 'index.html'), 'utf8');
  const server = await serve((req, res) => {
    if (req.url === '/' || req.url === '/index.html') {
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end(html);
    }
    res.writeHead(404, { 'content-type': 'text/html' });
    res.end('<h1>Not found</h1>');
  });
  const { port } = server.address();
  try {
    const { report } = await runJson([`http://127.0.0.1:${port}/`]);
    const assets = report.findings.filter((f) => f.check === 'assets' && f.severity === 'error');
    assert.equal(assets.length, 0, JSON.stringify(assets));
    const forms = report.findings.filter((f) => f.check === 'forms' && f.severity === 'error');
    assert.equal(forms.length, 1);
  } finally {
    server.close();
  }
});

test('--only limits the checks that run', async () => {
  const { report } = await runJson([fixture('bad-form'), '--only', 'meta']);
  assert.ok(report.findings.every((f) => f.check === 'meta'), JSON.stringify(report.findings));
});

test('a form that says out loud it is a demo is a note, not an error', async () => {
  const { code, report } = await runJson([fixture('honest-demo')]);
  const formFindings = report.findings.filter((f) => f.check === 'forms');
  assert.ok(formFindings.some((f) => f.severity === 'info' && /says it is a demo/.test(f.message)), JSON.stringify(formFindings));
  assert.equal(formFindings.filter((f) => f.severity === 'error').length, 0);
  assert.equal(code, 0);
});

test('a compound demo notice ("This is a template demo. Connect your endpoint…") is a note too', async () => {
  const { code, report } = await runJson([fixture('honest-demo-compound')]);
  const formFindings = report.findings.filter((f) => f.check === 'forms');
  assert.equal(formFindings.filter((f) => f.severity === 'error').length, 0, JSON.stringify(formFindings, null, 2));
  assert.ok(formFindings.some((f) => f.severity === 'info' && /says it is a demo/.test(f.message)), JSON.stringify(formFindings));
  assert.equal(code, 0);
});

test('a stylesheet that points at a font missing from the build is an error', async () => {
  const { code, report } = await runJson([fixture('missing-assets')]);
  assert.equal(code, 1);
  const refs = report.findings.filter((f) => f.check === 'assets-refs' && f.severity === 'error');
  assert.ok(refs.some((f) => /font|brand\.woff2|stylesheet references/.test(`${f.message} ${f.evidence || ''}`)), JSON.stringify(refs, null, 2));
  assert.ok(refs.some((f) => /hero\.jpg/.test(f.evidence || '')), JSON.stringify(refs, null, 2));
});

test('a font family nobody provides is a warning, and one with an @font-face is not', async () => {
  const { report } = await runJson([fixture('missing-assets'), '--only', 'fonts']);
  const fonts = report.findings.filter((f) => f.check === 'fonts');
  assert.ok(fonts.some((f) => /Ghost Sans/.test(f.message)), JSON.stringify(fonts));
  assert.ok(!fonts.some((f) => /Brand Sans/.test(f.message)), JSON.stringify(fonts));
});
