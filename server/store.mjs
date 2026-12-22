// The kitchen file: <data dir>/kitchen.json. Version 1 files are read as they are and migrated in memory;
// every write stores version 2 (the first one keeps a copy of the old file next to it).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalizeKitchen, emptyKitchen } from '@cookhoard/core';
import { withFileLock } from './lock.mjs';
import { writeJsonAtomic } from './hoard-commons/server.js';

export { normalizeKitchen };

export function dataDir(env = process.env) {
  return env.COOKHOARD_DATA_DIR || path.join(env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'CookHoard');
}

export function dataFile(env = process.env) {
  return path.join(dataDir(env), 'kitchen.json');
}

let draft = null;

/** Run synchronous work on a draft of the kitchen: what it writes is read back inside and thrown away at the end. */
export function rehearse(work) {
  const outer = draft;
  draft = readKitchen();
  try { return work(); } finally { draft = outer; }
}

export function readKitchen(file = dataFile()) {
  if (draft && file === dataFile()) return structuredClone(draft);
  if (!fs.existsSync(file)) return emptyKitchen();
  return normalizeKitchen(JSON.parse(fs.readFileSync(file, 'utf8')));
}

export function writeKitchen(state, file = dataFile()) {
  writeJsonAtomic(file, state);
}

function keepVersionOne(file) {
  try {
    if (!fs.existsSync(file)) return;
    const head = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (head?.version === 1) {
      const backup = `${file}.v1.bak`;
      if (!fs.existsSync(backup)) fs.copyFileSync(file, backup);
    }
  } catch { /* unreadable file: normalizeKitchen reports it before we get here */ }
}

let watching = null;
/** `fn(before, after)` sees the kitchen at each write, as it was and as it is left: the record of what agents change needs both. */
export const watchKitchen = (fn) => { watching = fn; };

/** Read, transform and write under the cross-process lock. Returning null skips the write. A throw writes nothing. */
export function updateKitchen(transform, file = dataFile()) {
  if (draft && file === dataFile()) {
    const next = transform(structuredClone(draft));
    if (next !== null) draft = structuredClone(next);
    return structuredClone(draft);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  return withFileLock(file, () => {
    const current = readKitchen(file);
    const next = transform(structuredClone(current));
    if (next === null) return current;
    keepVersionOne(file);
    writeKitchen(next, file);
    watching?.(current, next);
    return next;
  });
}
