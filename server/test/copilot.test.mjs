// The Faustus copilot relay inside the app: /api/copilot/* routes, the launcher tag in the served page, and the manifest.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { ROOT } from '../version.mjs';

const DIST = path.join(ROOT, 'apps', 'web', 'dist');
const INDEX = path.join(DIST, 'index.html');
const hadIndex = fs.existsSync(INDEX);
let fake;
let server;
let base;
let scope;
let before_env;
let holdCapabilities;

before(async () => {
  // A stand-in for Faustus: the capabilities probe and the panel script.
  fake = http.createServer(async (req, res) => {
    if (req.url === '/api/hoard-copilot/capabilities') {
      if (holdCapabilities) await holdCapabilities();
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify({ contract_version: '1' }));
    }
    if (req.url === '/api/hoard-copilot/panel.js') { res.setHeader('content-type', 'application/javascript'); return res.end('export const panel = true;'); }
    res.statusCode = 404; return res.end('{}');
  });
  await new Promise((resolve) => fake.listen(0, '127.0.0.1', resolve));
  before_env = process.env.HOARD_FAUSTUS_URL;
  process.env.HOARD_FAUSTUS_URL = `http://127.0.0.1:${fake.address().port}`;
  if (!hadIndex) { fs.mkdirSync(DIST, { recursive: true }); fs.writeFileSync(INDEX, '<!doctype html><html><head></head><body><div id="root"></div></body></html>'); }
  const { scratch } = await import('./helpers.mjs');
  const { createApp } = await import('../app.mjs');
  scope = scratch();
  const { app } = createApp({ dataDir: scope.dir, serveStatic: true });
  server = await new Promise((resolve) => { const srv = app.listen(0, '127.0.0.1', () => resolve(srv)); });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server?.close();
  scope?.done();
  await new Promise((resolve) => fake.close(resolve));
  if (before_env === undefined) delete process.env.HOARD_FAUSTUS_URL; else process.env.HOARD_FAUSTUS_URL = before_env;
  if (!hadIndex) fs.rmSync(DIST, { recursive: true, force: true });
});

test('copilot info returns local metadata while discovery is blocked', async () => {
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  holdCapabilities = async () => { started.resolve('probe'); await release.promise; };
  const reply = fetch(`${base}/api/copilot/info`, { signal: AbortSignal.timeout(60000) });
  try {
    assert.equal(await Promise.race([reply.then(() => 'response'), started.promise]), 'response');
    const response = await reply;
    assert.equal(response.status, 200);
    const info = await response.json();
    assert.equal(info.app_id, 'cookhoard');
    assert.equal(info.panel_url, '/api/copilot/panel.js');
    assert.ok(info.data_space_id);
  } finally {
    holdCapabilities = null;
    release.resolve();
    const response = await reply.catch(() => null);
    if (response && !response.bodyUsed) await response.arrayBuffer();
  }
});

test('/api/copilot/info names the app and points at the same-origin panel', async () => {
  const response = await fetch(`${base}/api/copilot/info`);
  assert.equal(response.status, 200);
  const info = await response.json();
  assert.equal(info.app_id, 'cookhoard');
  assert.equal(info.panel_url, '/api/copilot/panel.js');
  assert.ok(info.data_space_id);
});

test('the panel script is relayed and the launcher is served', async () => {
  const panel = await fetch(`${base}/api/copilot/panel.js`);
  assert.equal(panel.status, 200);
  assert.match(await panel.text(), /panel = true/);
  const launcher = await fetch(`${base}/api/copilot/launcher.js`);
  assert.equal(launcher.status, 200);
  assert.match(launcher.headers.get('content-type'), /javascript/);
  assert.match(await launcher.text(), /hoardCopilot/);
});

test('the settings link redirects to the discovered Faustus instance', async () => {
  const info = await (await fetch(`${base}/api/copilot/info`)).json();
  const response = await fetch(new URL(info.settings_url, base), { redirect: 'manual' });
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), process.env.HOARD_FAUSTUS_URL + '/studio/settings');
});

test('the page the app serves carries the launcher tag exactly once', async () => {
  const html = await (await fetch(`${base}/`)).text();
  assert.match(html, /<script type="module" src="\/api\/copilot\/launcher\.js"><\/script>/);
  assert.equal((html.match(/launcher\.js/g) || []).length, 1);
});

test('the proxy only relays the copilot\'s own routes', async () => {
  const bad = await fetch(`${base}/api/copilot/proxy`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: '/api/admin/secrets', method: 'GET' }) });
  assert.equal(bad.status, 400);
});

test('the manifest declares the copilot contract and what the context sends', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'faustus-plugin.json'), 'utf8'));
  const copilot = manifest['x-family'].copilot;
  assert.equal(copilot.provider, 'faustus');
  assert.equal(copilot.contract, '1.0');
  assert.equal(copilot.panel, '/api/copilot/panel.js');
  for (const key of ['recipe', 'draft', 'pantry_item', 'view.editor']) assert.ok(copilot.context.includes(key), key);
  assert.deepEqual(manifest['x-events'], ['cookhoard.pantry.expiring', 'cookhoard.recipe.imported', 'cookhoard.menu.planned']);   // the existing declarations are untouched
});

test('copilot keeps the saved space when the family token path is separate', async (t) => {
  const { createApp } = await import('../app.mjs');
  const fixture = fs.mkdtempSync(path.join(scope.dir, 'copilot-identity-'));
  const kitchenDir = path.join(fixture, 'kitchen');
  const tokenDir = path.join(fixture, 'family');
  const spaceId = 'c635c4ff-788e-4e31-b409-db20c16c13da';
  fs.mkdirSync(tokenDir);
  fs.writeFileSync(path.join(tokenDir, 'copilot-space-id'), spaceId);

  const oldTokenFile = process.env.HOARD_TOKEN_FILE;
  const oldDataDir = process.env.COOKHOARD_DATA_DIR;
  t.after(() => {
    if (oldTokenFile === undefined) delete process.env.HOARD_TOKEN_FILE;
    else process.env.HOARD_TOKEN_FILE = oldTokenFile;
    process.env.COOKHOARD_DATA_DIR = oldDataDir;
  });
  process.env.HOARD_TOKEN_FILE = path.join(tokenDir, 'family-token.fixture');
  const { app } = createApp({ dataDir: kitchenDir });
  const listener = await new Promise((resolve) => {
    const running = app.listen(0, '127.0.0.1', () => resolve(running));
  });
  t.after(() => {
    listener.closeAllConnections();
    return new Promise((resolve) => listener.close(resolve));
  });

  const response = await fetch(`http://127.0.0.1:${listener.address().port}/api/copilot/info`);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).data_space_id, spaceId);
  assert.equal(fs.existsSync(path.join(kitchenDir, 'copilot-space-id')), false);
});
