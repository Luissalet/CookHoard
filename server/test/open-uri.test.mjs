// x-family.open: the Hub's own resolver turns a recipe's URI into the page that shows it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseRoute } from '../../apps/web/src/family.js';
import { recipeUri, recipeIdOf } from '../related.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HUB = process.env.HOARD_HUB_DIR || path.resolve(ROOT, '..', 'Hoard Hub');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'faustus-plugin.json'), 'utf8'));

// [uri, path expected under the app's address]
const CASES = [
  ['hoard://cookhoard/recipe/r_1a2b', '/?family=1#/recipes/r_1a2b'],
  ['hoard://cookhoard/recipe/seed-tortilla', '/?family=1#/recipes/seed-tortilla'],
  ['hoard://cookhoard/recipe/a%20b', '/?family=1#/recipes/a%20b'],
  ['hoard://cookhoard/recipe-draft/sample', '/?family=1#/import/drafts/sample'],
  ['hoard://cookhoard/pantry-item/sample', '/?family=1#/pantry/sample'],
  ['hoard://cookhoard/price-history/sample', '/?family=1#/prices/sample'],
  ['hoard://cookhoard/ticket/sample', '/?family=1#/prices/ticket/sample'],
  ['hoard://cookhoard/shopping/current', '/?family=1#/shopping'],
  ['hoard://cookhoard/menu-day/2026-09-10', '/?family=1#/menu/date/2026-09-10'],
  ['hoard://cookhoard/menu-purchase/sample', '/?family=1#/shopping/orders/sample'],
  ['hoard://cookhoard/menu-purchase/sample#receive', '/?family=1#/shopping/orders/sample/receive'],
  ['hoard://cookhoard/menu-purchase/sample#line:sample%3Aapple', '/?family=1#/shopping/orders/sample/sample%3Aapple'],
  ['hoard://cookhoard/menu-purchase/sample#receipt:family%3Asample-receipt', '/?family=1#/shopping/orders/sample/receipt/family%3Asample-receipt'],
  ['hoard://cookhoard/pantry-place/nevera', '/?family=1#/pantry/place/nevera'],
  ['hoard://cookhoard/pantry-place/nevera#item:sample', '/?family=1#/pantry/sample'],
];

const RESOLVER = `
import json, sys
sys.path.insert(0, sys.argv[1])
from hoard_link.hub.open_uri import declared_patterns, resolve
data = json.loads(sys.stdin.read())
family = data["manifest"].get("x-family") or {}
patterns, errors = declared_patterns(family)
apps = [{"id": data["manifest"]["id"], "name": data["manifest"]["name"], "url": "http://app.test", "state": "running",
         "launchable": True, "family": family}]
print(json.dumps({"patterns": len(patterns), "errors": errors, "results": [resolve(c[0], c[1], apps) for c in data["cases"]]}))
`;

function hubResolve(t, cases) {
  const python = ['.venv/Scripts/python.exe', '.venv/bin/python', 'venv/Scripts/python.exe', 'venv/bin/python']
    .map((rel) => path.join(HUB, rel)).find((p) => fs.existsSync(p));
  if (!python || !fs.existsSync(path.join(HUB, 'hoard_link', 'hub', 'open_uri.py'))) {
    t.skip('the Hub repository (with its venv) is not next to this one; set HOARD_HUB_DIR');
    return null;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cookhoard-open-uri-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'resolve_with_hub.py'), RESOLVER);
  const out = spawnSync(python, [path.join(dir, 'resolve_with_hub.py'), HUB], { input: JSON.stringify({ manifest, cases }), encoding: 'utf8', cwd: dir, timeout: 120000 });
  assert.equal(out.status, 0, out.stderr);
  return JSON.parse(out.stdout);
}

test('the declared patterns are valid for the Hub', (t) => {
  assert.equal(manifest['x-family'].open.length, 13);
  const answer = hubResolve(t, []);
  if (!answer) return;
  assert.deepEqual(answer.errors, []);
  assert.equal(answer.patterns, 13);
});

test('known family item addresses open the detail page and unlisted types open the home page', (t) => {
  const answer = hubResolve(t, [...CASES.map(([uri]) => [uri, null]), ['hoard://cookhoard/menu/2026-W37', null]]);
  if (!answer) return;
  CASES.forEach(([uri, expected], i) => {
    assert.ok(answer.results[i].ok && answer.results[i].exact, uri);
    assert.equal(answer.results[i].url, `http://app.test${expected}`, uri);
  });
  assert.equal(answer.results[CASES.length].exact, false);
});

test('the interface parses family arrivals and can recover from invalid encoding', () => {
  const part = parseRoute({ search: '?family=1', hash: '#/import/drafts/a%20b' }, ['import']);
  assert.deepEqual(part, { screen: 'import', params: ['drafts', 'a b'], fromFamily: true });
  assert.equal(parseRoute({ search: '', hash: '#/import/drafts/%ZZ' }, ['import']).invalid, true);
});

test('the URI of a recipe round-trips through its id', () => {
  assert.equal(recipeUri('r_1a2b'), 'hoard://cookhoard/recipe/r_1a2b');
  assert.equal(recipeUri("a b/c'd"), 'hoard://cookhoard/recipe/a%20b%2Fc%27d');
  assert.equal(recipeIdOf(recipeUri("a b/c'd")), "a b/c'd");
  for (const other of ['hoard://links/link/7', 'hoard://cookhoard/recipe/', 'hoard://cookhoard/recipe/a/b', 'hoard://cookhoard/menu/1', '']) assert.equal(recipeIdOf(other), null, other);
});
