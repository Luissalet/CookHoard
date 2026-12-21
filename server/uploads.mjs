// Photos and documents the person picks in the browser (or takes with the phone): kept in <data>/uploads while they are read, deleted afterwards.
import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from './store.mjs';

const folder = () => path.join(dataDir(), 'uploads');
const TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/heic': '.heic', 'application/pdf': '.pdf', 'text/plain': '.txt',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx' };
const DAY_MS = 86_400_000;

export function installUploads(app) {
  app.post('/api/uploads', express.raw({ type: () => true, limit: '40mb' }), (req, res) => {
    const extension = TYPES[String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase()];
    if (!extension) return res.status(415).json({ error: 'Sube una foto, un PDF o un documento.', code: 'upload_type' });
    if (!req.body?.length) return res.status(400).json({ error: 'El fichero está vacío.', code: 'upload_empty' });
    fs.mkdirSync(folder(), { recursive: true });
    // A file whose reading failed stays for a retry; the next upload clears the ones left from other days.
    for (const name of fs.readdirSync(folder())) {
      const old = path.join(folder(), name);
      if (Date.now() - fs.statSync(old).mtimeMs > DAY_MS) fs.rmSync(old, { force: true });
    }
    const file = path.join(folder(), `${crypto.randomUUID()}${extension}`);
    fs.writeFileSync(file, req.body);
    return res.json({ path: file, bytes: req.body.length });
  });
}

/** Removes a file of the uploads folder once it has been read; any other path is left alone. */
export function deleteUpload(file) {
  if (path.dirname(path.resolve(String(file))) === path.resolve(folder())) fs.rmSync(file, { force: true });
}
