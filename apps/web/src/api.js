// Every screen talks to the same tools the assistant uses: POST /api/tools/<name>.
export class ApiError extends Error {
  constructor(message, status, code) { super(message); this.status = status; this.code = code; }
}

export async function call(name, args = {}) {
  let response;
  try {
    response = await fetch(`/api/tools/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  } catch {
    throw new ApiError('offline', 0, 'offline');
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(body.error || `Error ${response.status}`, response.status, body.code);
  return body;
}

export async function health() {
  try { const r = await fetch('/api/health'); return r.ok ? await r.json() : null; } catch { return null; }
}

/** Sends a photo, a PDF or a document to the server; returns the path the reading tools take. */
export async function upload(file) {
  let response;
  try {
    response = await fetch('/api/uploads', { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file });
  } catch {
    throw new ApiError('offline', 0, 'offline');
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(body.error || `Error ${response.status}`, response.status, body.code);
  return body.path;
}
