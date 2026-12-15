/** Large originals bypass the hosting request limit using an owner-bound private upload. */
export async function uploadDocument(file: File, queue = false) {
  const data = new FormData();
  if (queue) data.append('queue', 'true');
  if (file.size > 3 * 1024 * 1024) {
    const prepared = await fetch('/api/documents/upload', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: file.name, size: file.size, mime: file.type === 'image/jpg' ? 'image/jpeg' : file.type }), signal: AbortSignal.timeout(30_000) });
    const authorization = await prepared.json();
    if (!prepared.ok) throw new Error(authorization.error || 'Impossible de préparer l’envoi.');
    const body = new FormData();
    body.append('cacheControl', '3600');
    body.append('', file);
    const sent = await fetch(authorization.signedUrl, { method: 'PUT', body, signal: AbortSignal.timeout(300_000) });
    if (!sent.ok) throw new Error('Le transfert du fichier a échoué. Réessayez.');
    data.append('uploadTicket', authorization.ticket);
  } else {
    data.append('file', file);
  }
  return fetch('/api/documents/import', { method: 'POST', body: data, signal: AbortSignal.timeout(300_000) });
}
