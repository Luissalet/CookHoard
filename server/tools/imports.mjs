// Importing recipes: video links and reels, pasted text, and the draft review step (get, edit, accept, discard).
import crypto from 'node:crypto';
import { draftToRecipe, parseRecipeText, platformOf } from '@cookhoard/core';
import { readKitchen, updateKitchen } from '../store.mjs';
import { nowIso } from '../clock.mjs';
import { callApp, emit } from '../hub.mjs';
import { parse as parseFamilyUri } from '../hoard-commons/fam-open.js';
import { importVideo } from '../importers/video.mjs';
import { createDraft, findDraft } from '../importers/drafts.mjs';
import { z, fail, tool, lexOf, recipeSummary, withThingUri } from './common.mjs';
import { docsExtract } from '../hoard-commons/fam-services.js';
import { deleteUpload } from '../uploads.mjs';

export const draftSummary = (draft) => ({ id: draft.id, kind: draft.kind, title: draft.title, url: draft.url ?? null, platform: draft.media?.platform ?? null,
  uploader: draft.media?.uploader ?? null, thumbnail: draft.media?.thumbnail ?? null, created_at: draft.createdAt, confidence: draft.confidence,
  ingredients: draft.ingredients.length, steps: draft.steps.length, servings: draft.servings ?? null, notes: draft.status_notes });

const editsSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(), description: z.string().max(1000).optional(), servings: z.number().int().positive().nullable().optional(),
  prep_min: z.number().int().min(0).nullable().optional(), cook_min: z.number().int().min(0).nullable().optional(),
  ingredients: z.array(z.object({ name: z.string().trim().min(1).max(100), quantity: z.number().positive().nullable().optional(), unit: z.string().max(30).nullable().optional(),
    optional: z.boolean().optional(), note: z.string().max(200).optional() })).min(1).max(60).optional(),
  steps: z.array(z.union([z.string().trim().min(1).max(1000), z.object({ text: z.string().trim().min(1).max(1000), timerSec: z.number().int().min(1).max(86400).optional() })])).min(1).max(60).optional(),
}).describe('Corrections to apply before saving; omitted fields keep what was read.');

/** Turn a draft into a saved recipe. Used by the tool and by the UI. */
export function acceptDraft(draftId, edits = {}) {
  let accepted;
  const state = updateKitchen((current) => {
    const draft = findDraft(current, draftId) || fail('Borrador no encontrado.');
    const id = `local-${crypto.randomUUID()}`;
    const { recipe, newIngredients } = draftToRecipe(draft, { title: edits.title, description: edits.description, servings: edits.servings, prepMin: edits.prep_min, cookMin: edits.cook_min,
      ingredients: edits.ingredients, steps: edits.steps }, id, nowIso(), lexOf(current));
    if (!recipe.ingredients.length || !recipe.steps.length) fail('Una receta necesita al menos un ingrediente y un paso: corrígelo en edits antes de guardar.');
    for (const created of newIngredients) if (!current.userIngredients.some((u) => u.id === created.id)) current.userIngredients.push(created);
    const kind = draft.kind === 'web' ? 'url' : draft.kind;
    const used = Object.keys(draft.sources);
    recipe.source = { kind, ...(draft.url ? { url: draft.url } : {}), ...(draft.media?.platform ? { platform: draft.media.platform } : {}),
      ...(draft.media?.uploader ? { uploader: draft.media.uploader } : {}), ...(draft.media?.thumbnail ? { thumbnail: draft.media.thumbnail } : {}),
      importedAt: nowIso(), evidence: used };
    if (draft.url) recipe.sourceUrl = draft.canonicalUrl || draft.url;
    if (draft.media?.thumbnail) recipe.image = `/${draft.media.thumbnail}`;
    current.recipes.push(recipe);
    current.drafts = current.drafts.filter((d) => d.id !== draftId);
    accepted = id;
    return current;
  });
  const recipe = state.recipes.find((r) => r.id === accepted);
  emit('cookhoard.recipe.imported', { recipe_id: recipe.id, title: recipe.title, source: recipe.source?.kind ?? 'manual' });
  return { recipe: recipeSummary(recipe, state), steps: recipe.steps, drafts_left: state.drafts.length };
}

async function importTextDraft({ text, title, url, use_model }) {
  const parsed = parseRecipeText(text);
  if (!parsed.ingredients.length && !parsed.steps.length && !use_model) {
    fail('No he reconocido ingredientes ni pasos en el texto.', { code: 'recipe_text_unrecognised' });
  }
  const draft = await createDraft({ kind: 'text', title, url, canonicalUrl: url, sources: { text }, media: url && !url.startsWith('hoard://') ? { platform: platformOf(url) } : undefined, useModel: use_model });
  if (!draft.ingredients.length && !draft.steps.length) {
    updateKitchen((current) => { current.drafts = current.drafts.filter((d) => d.id !== draft.id); return current; });
    const missingModel = draft.status_notes.model?.startsWith('no_model');
    fail(`No he reconocido una receta en el texto${missingModel ? ' y no hay modelo local para estructurarlo' : ''}.`,
      { code: missingModel ? 'recipe_text_no_model' : 'recipe_text_unrecognised' });
  }
  return withThingUri({ status: 'draft', draft, summary: draftSummary(draft) });
}

export const IMPORT_TOOLS = [
  tool({ name: 'import_recipe_video', openWorld: true,
    schema: z.object({ url: z.url().refine((v) => /^https?:\/\//i.test(v), 'Usa un enlace HTTP o HTTPS.'), caption: z.string().max(20000).optional(), transcript_text: z.string().max(60000).optional(),
      use_model: z.boolean().default(true), force: z.boolean().default(false) }),
    description: 'Read a recipe from a video or reel link into a draft to review. Receta desde un vídeo o reel.\nReads the caption, subtitles, the spoken audio (transcribed by Funes) and text on screen, then structures it; every line keeps its evidence and nothing is saved until recipe_draft_accept. caption / transcript_text can supply text the platform did not give. Says exactly which step could not run (no yt-dlp, login needed, no model).\nSinónimos: receta de este reel, receta de un vídeo, importar de Instagram, receta de TikTok, receta de YouTube',
    run: async ({ url, caption, transcript_text, use_model, force }) => {
      const result = await importVideo({ url, caption, transcript_text, use_model, force });
      return withThingUri(result.status === 'draft' ? { ...result, summary: draftSummary(result.draft) } : result);
    } }),

  tool({ name: 'import_recipe_text', schema: z.object({ text: z.string().trim().min(10).max(60000), title: z.string().trim().max(120).optional(), url: z.string().max(2000).optional(), use_model: z.boolean().default(true) }),
    description: 'Read a recipe from pasted text (Spanish or English) into a draft to review. Receta desde texto pegado.\nUnderstands ingredient lists with quantities, numbered steps, times and servings; unclear parts are filled by the local model when available and flagged. Nothing is saved until recipe_draft_accept.\nSinónimos: pega esta receta, receta de un mensaje, apunta esta receta, receta del WhatsApp, copiar receta',
    run: importTextDraft }),

  tool({ name: 'import_recipe_file', openWorld: true, schema: z.object({ path: z.string().trim().min(3).max(1000), title: z.string().trim().max(120).optional(), use_model: z.boolean().default(true) }),
    description: 'Read a recipe from a photo, PDF or document into a draft to review. Receta desde una foto o un PDF.\nTakes an absolute path on this computer; the paperwork app reads the text (OCR for photos and scans). Nothing is saved until recipe_draft_accept.\nSinónimos: foto de una receta, receta de un libro, receta escaneada, receta escrita a mano, PDF con receta',
    run: async ({ path: file, title, use_model }) => {
      const read = await docsExtract(file, { maxPages: 12, timeoutS: 240 });
      const text = String(read.text ?? '').trim().slice(0, 60_000);
      if (!read.ok) return { status: 'reader_unavailable', why: read.error, message: `No se ha podido leer el archivo: ${read.error}` };
      if (text.length < 20) return { status: 'no_text', message: 'No hay texto que leer en ese archivo. Con una foto más nítida o el texto pegado sale.' };
      const result = await importTextDraft({ text, title, use_model });
      deleteUpload(file);
      return result;
    } }),

  tool({ name: 'import_recipe_family_link', openWorld: true,
    schema: z.object({ uri: z.string().trim().min(1), use_model: z.boolean().default(true) }),
    description: 'Import a saved family link as a recipe draft. Importar un enlace guardado.\nUse the family address of a saved link. Reads text already extracted by the library, keeps the source URL and opens a draft for review.\nSinónimos: importar enlace guardado, receta desde la biblioteca de enlaces',
    run: async ({ uri, use_model }) => {
      const target = parseFamilyUri(uri);
      if (target?.app !== 'links' || target.kind !== 'link' || !target.id) {
        fail('Introduce la dirección de un enlace guardado.', { code: 'invalid_family_link' });
      }

      const pageSize = 20_000;
      let text = '';
      let title;
      let url;
      for (let offset = 0; offset < 60_000; offset += pageSize) {
        const answer = await callApp('links', 'read_link', { id: target.id, offset, max_chars: pageSize }, { timeoutMs: 5000 });
        if (!answer.ok) fail('La biblioteca de enlaces no ha podido leer el enlace.', { code: 'family_link_unavailable' });
        const page = answer.result;
        title ??= page?.title?.slice(0, 120);
        url ??= /^https?:\/\//i.test(page?.url ?? '') ? page.url : undefined;
        text += page?.text ?? '';
        if (!page?.has_more) break;
      }
      if (!text.trim()) fail('El enlace guardado todavía no tiene texto.', { code: 'family_link_empty' });
      return importTextDraft({ text, title, url, use_model });
    } }),

  tool({ name: 'import_recipe_family_document', openWorld: true,
    schema: z.object({ uri: z.string().trim().min(1), use_model: z.boolean().default(true) }),
    description: 'Read an archived family document as a recipe draft. Importar una receta de un documento.\nUse the family address of a document or page. Reads extracted text and returns a draft with a link back to its source.\nSinónimos: receta de un documento, importar del archivo, receta de una página',
    run: async ({ uri, use_model }) => {
      const target = parseFamilyUri(uri);
      if (target?.app !== 'kafka' || target.kind !== 'document' || !target.id) {
        fail('Introduce la dirección de un documento de la familia.', { code: 'invalid_family_document' });
      }

      const page = /^page:(\d+)$/i.exec(target.locator ?? '');
      const answer = await callApp('kafka', 'doc_get', { doc: target.id, include_text: true,
        ...(page ? { pages: [Number(page[1])] } : {}) }, { timeoutMs: 15_000 });
      if (!answer.ok) fail('El archivo no ha podido leer el documento.', { code: 'family_document_unavailable' });
      const text = (answer.result?.pages ?? []).map(({ text }) => text).filter(Boolean).join('\n\n').slice(0, 60_000);
      if (!text.trim()) fail('El documento todavía no tiene texto extraído.', { code: 'family_document_empty' });

      const title = answer.result?.document?.title?.slice(0, 120);
      const source = target.locator ? `${target.uri}#${target.locator}` : target.uri;
      const result = await importTextDraft({ text, title, url: source, use_model });
      return { ...result, uri: `hoard://cookhoard/recipe-draft/${encodeURIComponent(result.draft.id)}` };
    } }),

  tool({ name: 'recipe_drafts_list', readOnly: true, schema: z.object({}),
    description: 'List recipe drafts waiting for review. Borradores de recetas pendientes.\nSinónimos: borradores, recetas por revisar, importaciones pendientes',
    run: () => ({ drafts: readKitchen().drafts.map(draftSummary) }) }),

  tool({ name: 'recipe_draft_get', readOnly: true, schema: z.object({ draft_id: z.string().min(1) }),
    description: 'One recipe draft with the evidence of every line and what is missing. Revisar un borrador.\nSpeech (subtitles, transcript) is read as prose and never as a list; drafts built from it carry a note to check quantities and a lower confidence. Description text only gives steps or ingredients when it has list form; otherwise what was said wins.\nEach ingredient and step says which text it was read from (caption, subtitles, transcript, screen, text) and whether the evidence was verified.\nSinónimos: ver borrador, evidencia, de dónde sale, revisar importación',
    run: ({ draft_id }) => ({ draft: findDraft(readKitchen(), draft_id) || fail('Borrador no encontrado.', { status: 404 }) }) }),

  tool({ name: 'recipe_draft_accept', schema: z.object({ draft_id: z.string().min(1), edits: editsSchema.optional() }),
    description: 'Save a reviewed recipe draft as a recipe, with optional corrections. Guardar el borrador como receta.\nNew ingredient names join your dictionary. Returns the saved recipe; the draft is removed.\nSinónimos: guardar receta importada, aceptar borrador, confirmar receta, está bien así',
    run: ({ draft_id, edits }) => acceptDraft(draft_id, edits ?? {}) }),

  tool({ name: 'recipe_draft_discard', destructive: true, idempotent: true, schema: z.object({ draft_id: z.string().min(1) }),
    description: 'Discard a recipe draft. Descartar un borrador.\nSinónimos: borrar borrador, descartar importación, no es una receta',
    run: ({ draft_id }) => {
      const state = updateKitchen((current) => { current.drafts = current.drafts.filter((d) => d.id !== draft_id); return current; });
      return { discarded: draft_id, drafts_left: state.drafts.length };
    } }),
];
