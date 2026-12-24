// «Related across the family» on a recipe and «family links»: the routes, the minimal question (title and main ingredient
// names only), the imposed scope, the guard, and the page mounting the element. The family memory is the hub double;
// every recipe, note and address here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createApp } from '../app.mjs';
import { callTool } from '../tools/index.mjs';
import { readKitchen } from '../store.mjs';
import { OWNERS } from '../hoard-commons/fam-services.js';
import * as famRelated from '../hoard-commons/fam-related.js';
import { forget as forgetOpen } from '../hoard-commons/fam-open.js';
import { relatedQuery, recipeUri, RELATED_SCOPE } from '../related.mjs';
import { FamilyRelated, FamilyLinks, familyRecipeSource, relatedAttributes, recipeUri as pageRecipeUri } from '../../apps/web/src/family.js';
import { scratch, fakeHub, fixedClock } from './helpers.mjs';

const RECALL = `${OWNERS.know}.mopple_recall`;
const { forget } = famRelated;
const allScopes = Object.hasOwn(famRelated, 'ALL_SCOPE');
const SECRETS = ['Descripcion reservada', 'Nota de cocina reservada', 'recetas.example', 'Paso reservado', 'Autora Inventada'];
const hit = (uri, title, extra = {}) => ({ uri, title, kind: 'note', snippet: `${title} con quimbombo`, scope: { sphere: 'personal' }, ...extra });

async function serve(t, hubOptions = {}) {
  const s = scratch(); fixedClock();
  const hub = fakeHub(hubOptions);
  forget(); forgetOpen();
  const { app } = createApp({ dataDir: s.dir, serveStatic: false });
  const server = await new Promise((resolve) => { const srv = app.listen(0, '127.0.0.1', () => resolve(srv)); });
  t.after(() => { server.closeAllConnections?.(); server.close(); forget(); forgetOpen(); s.done(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  await callTool('save_recipe', { title: 'Guiso Zebraquark', description: 'Descripcion reservada https://recetas.example/guiso',
    ingredients: [{ name: 'quimbombo', quantity: 300, unit: 'g' }, { name: 'arroz', quantity: 200, unit: 'g' }, { name: 'perejil', optional: true }],
    steps: ['Paso reservado: cuece todo 20 minutos.'] });
  const recipe = readKitchen().recipes.at(-1);
  await callTool('record_cooking', { recipe_id: recipe.id, servings_made: 2, servings_eaten: 2, notes: 'Nota de cocina reservada' });
  const get = async (url) => { const r = await fetch(base + url); return { status: r.status, body: await r.json() }; };
  const recalls = () => hub.log.calls.filter((c) => c.tool === 'mopple_recall');
  return { base, hub, recipe, get, recalls, port: server.address().port };
}

test('the question about a recipe is only its URI, title, main ingredient names and the server scope', () => {
  const recipe = { id: 'r 1', title: ' Guiso Zebraquark ', description: 'Descripcion reservada', sourceUrl: 'https://recetas.example/guiso',
    source: { kind: 'url', uploader: 'Autora Inventada' }, steps: [{ text: 'Paso reservado' }],
    ingredients: [{ ingredientId: 'arroz' }, { ingredientId: 'ajo', optional: true }, { ingredientId: 'arroz' }] };
  const q = relatedQuery(recipe);
  assert.deepEqual(Object.keys(q).sort(), ['scope', 'text', 'title', 'uri']);
  assert.equal(q.uri, 'hoard://cookhoard/recipe/r%201');
  assert.equal(q.title, 'Guiso Zebraquark');
  assert.deepEqual(q.scope, RELATED_SCOPE);
  assert.ok(q.text && !/ajo/i.test(q.text), `optional ingredients stay out: ${q.text}`);
  assert.equal(q.text.split(', ').length, 1, 'a repeated ingredient is named once');
  for (const secret of SECRETS) assert.ok(!JSON.stringify(q).includes(secret), secret);
  assert.equal(relatedQuery({ id: 'x', title: 'Solo titulo', ingredients: [] }).text, null);
  assert.equal(pageRecipeUri("a b/c'd"), recipeUri("a b/c'd"));
  assert.deepEqual(RELATED_SCOPE, allScopes ? 'all' : { sphere: 'personal' });
});

test('GET /api/family/related asks the memory with the title and ingredients only, in the imposed scope, and groups by app', async (t) => {
  let s;
  const hits = () => ({ hits: [
    hit(recipeUri(s.recipe.id), 'Guiso Zebraquark', { kind: 'recipe' }),                    // the recipe itself
    hit('hoard://cookhoard/recipe/otra', 'Otra receta de esta app'),                         // this app
    hit('hoard://links/link/7', 'Enlace guardado sobre el guiso'),
    hit('hoard://links/link/8', 'Otro enlace sobre quimbombo'),
    hit('hoard://kafka/document/5', 'Documento de trabajo', { scope: { sphere: 'work' } }),  // another scope
  ] });
  s = await serve(t, { calls: { [RECALL]: () => hits() } });
  // the page tries to send more: a title, an excerpt and another scope; all of it is ignored
  const qs = new URLSearchParams({ uri: recipeUri(s.recipe.id), title: 'Nota de cocina reservada', text: 'Descripcion reservada recetas.example', scope: 'work', limit: '6' });
  const r = await s.get(`/api/family/related?${qs}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  assert.equal(s.recalls().length, 1);
  const args = s.recalls()[0].args;
  assert.match(args.query, /^Guiso Zebraquark\b/);
  assert.match(args.query, /quimbombo/i);
  assert.ok(!/perejil/i.test(args.query), 'an optional ingredient left the app');
  if (allScopes) {
    assert.equal(args.scope_mode, 'all');
    assert.equal(args.scope, undefined);
  } else {
    assert.deepEqual(args.scope, { sphere: 'personal' });
  }
  const sent = JSON.stringify(s.hub.log.calls);
  for (const secret of SECRETS) assert.ok(!sent.includes(secret), `sent ${secret}`);
  assert.ok(!/reservad|https?:|20 minutos/i.test(sent), 'a description, a step, a note or an address left the app');
  assert.deepEqual(r.body.items.map((i) => i.uri), ['hoard://links/link/7', 'hoard://links/link/8', ...(allScopes ? ['hoard://kafka/document/5'] : [])]);
  if (allScopes) assert.equal(r.body.items.at(-1).scope.sphere, 'work');
  assert.deepEqual(r.body.apps.map((a) => [a.app, a.count]), [['links', 2], ...(allScopes ? [['kafka', 1]] : [])]);
});

test('an order finds family results from its saved reference and ingredients', async (t) => {
  const s = await serve(t, { calls: { [RECALL]: () => ({ hits: [hit('hoard://kafka/document/sample', 'Fixture delivery')] }) } });
  await callTool('set_menu_day', { day: 4, recipe_id: s.recipe.id, plan_if_missing: true });
  const { purchase } = await callTool('menu_purchase_prepare', { days: [4] });
  await callTool('menu_purchase_set_merchant', { purchase_id: purchase.id, merchant_name: 'Fixture Market', order_ref: 'FIXTURE-22' });
  const params = new URLSearchParams({ uri: purchase.uri, text: 'page text', scope: 'work' });
  const { status, body } = await s.get('/api/family/related?' + params);
  assert.equal(status, 200);
  assert.deepEqual(body.items.map(({ uri }) => uri), ['hoard://kafka/document/sample']);
  const [{ args }] = s.recalls();
  assert.match(args.query, /^FIXTURE-22/);
  assert.match(args.query, /arroz/i);
  assert.doesNotMatch(args.query, /Fixture Market|page text/);
  if (allScopes) {
    assert.equal(args.scope_mode, 'all');
    assert.equal(args.scope, undefined);
  } else {
    assert.deepEqual(args.scope, { sphere: 'personal' });
  }
});

test('no recipe, an unknown recipe or a URI of another app asks nothing', async (t) => {
  const s = await serve(t, { calls: { [RECALL]: () => ({ hits: [] }) } });
  for (const qs of ['title=Guiso', 'uri=hoard%3A%2F%2Fcookhoard%2Frecipe%2Fnadie', 'uri=hoard%3A%2F%2Flinks%2Flink%2F7&title=Guiso', 'uri=hoard%3A%2F%2Fcookhoard%2Fmenu%2F1']) {
    const r = await s.get(`/api/family/related?${qs}`);
    assert.equal(r.status, 404, qs);
    assert.equal(r.body.reason, 'unknown_recipe');
  }
  assert.equal(s.recalls().length, 0);
});

test('the memory failing answers ok:false with a reason, quickly', async (t) => {
  const s = await serve(t, { calls: { [RECALL]: () => ({ __error: 'memory is restarting', status: 503 }) } });
  const started = Date.now();
  const r = await s.get(`/api/family/related?recipe=${encodeURIComponent(s.recipe.id)}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, false);
  assert.ok(['memory_error', 'memory_unavailable', 'timeout', 'error'].includes(r.body.reason), r.body.reason);
  assert.ok(Date.now() - started < 2500);
});

test('the element and the links script are served; the open and describe routes answer', async (t) => {
  const s = await serve(t);
  for (const [url, file, mark] of [['/api/family/related.js', 'related.js', /customElements\.define\(TAG, HoardRelated\)/], ['/api/family/uri-links.js', 'uri-links.js', /enhance/], ['/api/family/known.js', 'known.js', /hoard-known/]]) {
    const js = await fetch(s.base + url);
    assert.equal(js.status, 200, url);
    assert.match(js.headers.get('content-type'), /javascript/);
    const text = await js.text();
    assert.equal(text, fs.readFileSync(new URL(`../hoard-commons/${file}`, import.meta.url), 'utf8'));
    assert.match(text, mark);
  }
  const open = await s.get('/api/family/related/open?uri=hoard%3A%2F%2Flinks%2Flink%2F7');
  assert.equal(open.status, 200);
  assert.equal(typeof open.body.ok, 'boolean');
  assert.equal((await s.get('/api/family/open?uri=not-a-uri')).status, 400);
  const described = await s.get('/api/family/open/describe?uri=hoard%3A%2F%2Flinks%2Flink%2F7');
  assert.equal(described.status, 200);
  assert.deepEqual([described.body.app, described.body.kind, described.body.id], ['links', 'link', '7']);
});

test('the routes sit behind the request guard', async (t) => {
  const s = await serve(t, { calls: { [RECALL]: () => ({ hits: [] }) } });
  const status = await new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: s.port, path: `/api/family/related?recipe=${encodeURIComponent(s.recipe.id)}`,
      headers: { host: 'evil.example', 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty' } },
    (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', reject);
    req.end();
  });
  assert.ok(status >= 400, String(status));
  assert.equal(s.recalls().length, 0);
});

test('the recipe page mounts <hoard-related> with the URI only and links the family URIs of its texts', () => {
  const html = renderToStaticMarkup(createElement(FamilyRelated, { recipeId: 'r 1', lang: 'en' }));
  assert.match(html, /<hoard-related uri="hoard:\/\/cookhoard\/recipe\/r%201" lang="en" limit="6"><\/hoard-related>/);
  assert.deepEqual(Object.keys(relatedAttributes('r 1')), ['uri', 'lang', 'limit']);
  assert.equal(relatedAttributes('r 1', 'fr').lang, 'es');
  const note = renderToStaticMarkup(createElement(FamilyLinks, { as: 'small', className: 'muted' }, 'Ver hoard://links/link/7'));
  assert.equal(note, '<small class="muted" data-family-links="">Ver hoard://links/link/7</small>');
  const page = fs.readFileSync(new URL('../../apps/web/src/screens/Recipes.jsx', import.meta.url), 'utf8');
  assert.match(page, /import \{ FamilyLinks, FamilyRelated, FamilySourceLink, useFamilyArrival \} from '\.\.\/family\.js';/);
  assert.match(page, /<FamilyRelated key=\{r\.id\} recipeId=\{r\.id\} lang=\{lang\} t=\{t\} onCount=\{setRelatedCount\} onImport=\{importRelated\} \/>/);
  assert.match(page, /<FamilyLinks as="p" className="muted" key=\{r\.description\}>\{r\.description\}<\/FamilyLinks>/);
  assert.match(page, /<FamilyLinks as="small" className="muted" key=\{m\.notes\}>/);
});

test('related recipe imports keep the exact document page and recognise saved links', () => {
  assert.deepEqual(familyRecipeSource('hoard://kafka/document/fixture', 'page:2'), {
    tool: 'import_recipe_family_document', uri: 'hoard://kafka/document/fixture#page%3A2',
  });
  assert.deepEqual(familyRecipeSource('hoard://links/link/fixture'), {
    tool: 'import_recipe_family_link', uri: 'hoard://links/link/fixture',
  });
  assert.equal(familyRecipeSource('hoard://cookhoard/recipe/fixture'), null);
});
