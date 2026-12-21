// Cross-process lock for kitchen.json: the app and an in-process MCP bridge may both write it, and a write must never lose the other's.
// A lock file created exclusively (wx) holds {pid, at}; one that is old or whose process is gone is stale and is taken over.
import fs from 'node:fs';
import { sleepSync } from './hoard-commons/server.js';

const LOCK_TIMEOUT = 'La cocina está siendo modificada por otro proceso; inténtalo de nuevo en unos segundos.';

const alive = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; }
};

function readLock(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

/**
 * Removes an abandoned lock. Between reading it and removing it its owner may have released it and another process taken it, so
 * only one contender at a time looks again, and it removes the very lock that was judged abandoned, never a newer one.
 */
function takeOver(lock, seen) {
  const guard = `${lock}.takeover`;
  try { fs.closeSync(fs.openSync(guard, 'wx')); } catch {
    try { if (Date.now() - fs.statSync(guard).mtimeMs > 5000) fs.rmSync(guard, { force: true }); } catch { /* gone */ }
    return false;
  }
  try {
    const now = readLock(lock);
    if ((now?.token ?? null) !== (seen?.token ?? null) || (!now && !fs.existsSync(lock))) return false;
    const aside = `${lock}.stale.${process.pid}.${Date.now()}`;
    fs.renameSync(lock, aside);
    fs.rmSync(aside, { force: true });
    return true;
  } catch { return false; } finally { fs.rmSync(guard, { force: true }); }
}

export function withFileLock(file, fn, { timeoutMs = 15000, staleMs = 10000 } = {}) {
  const lock = `${file}.lock`;
  const deadline = Date.now() + timeoutMs;
  const token = `${process.pid}:${Date.now()}:${Math.random().toString(36).slice(2)}`;
  let waited = 0;
  for (let retry = false; ; retry = true) {
    if (retry && Date.now() >= deadline) throw new Error(LOCK_TIMEOUT);
    try {
      const fd = fs.openSync(lock, 'wx');
      fs.writeSync(fd, JSON.stringify({ pid: process.pid, at: Date.now(), token }));
      fs.closeSync(fd);
      break;
    } catch (error) {
      const held = readLock(lock);
      // Windows may report EPERM for exclusive creation while another writer
      // holds this same lock. Retry only a readable lock owned by a live PID;
      // a genuine permission denial, missing or unreadable lock still throws.
      if (error.code !== 'EEXIST' && !(error.code === 'EPERM' && held && alive(held.pid))) throw error;
      if (Date.now() >= deadline) throw new Error(LOCK_TIMEOUT);
      // An empty file means its creator is between creating and writing it: only old ones count as abandoned.
      let stale;
      if (held) stale = !alive(held.pid) || Date.now() - (held.at || 0) > staleMs;
      else { try { stale = Date.now() - fs.statSync(lock).mtimeMs > 2000; } catch { continue; } }
      if (stale) {
        if (takeOver(lock, held)) continue;
      }
      waited = Math.min(waited + 5, 40);
      sleepSync(waited);
    }
  }
  try {
    return fn();
  } finally {
    const held = readLock(lock);
    if (held && held.token === token) fs.rmSync(lock, { force: true });
  }
}
