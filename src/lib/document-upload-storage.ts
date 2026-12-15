import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { StorageClient } from '@supabase/storage-js';

function uploadStorage() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Stockage temporairement indisponible.');
  return new StorageClient(`${url}/storage/v1`, { Authorization: `Bearer ${key}`, apikey: key });
}

const BUCKET = 'document-import-temporary';
const MAX = 25 * 1024 * 1024;
type Ticket = { path: string; name: string; mime: string; size: number; user: string | null; societe: string; expires: number };
function signature(value: string) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error('Stockage temporairement indisponible.');
  return createHmac('sha256', key).update(value).digest('base64url');
}
export function readUploadTicket(ticket: string, user: string | null, societe: string): Ticket {
  const [payload, mac] = ticket.split('.');
  const expected = signature(payload || '');
  if (!mac || mac.length !== expected.length || !timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) throw new Error('Autorisation d’envoi invalide.');
  const value: Ticket = JSON.parse(Buffer.from(payload, 'base64url').toString());
  if (value.user !== user || value.societe !== societe || value.expires < Date.now() || !/^incoming\/[a-f0-9-]+$/.test(value.path) || value.size <= 0 || value.size > MAX) throw new Error('Autorisation d’envoi expirée ou invalide.');
  return value;
}
export async function prepareUpload(name: string, mime: string, size: number, user: string | null, societe: string) {
  if (!['application/pdf', 'image/jpeg', 'image/png'].includes(mime) || !Number.isInteger(size) || size <= 0 || size > MAX) throw new Error('Utilisez un PDF, JPG ou PNG de 25 Mo maximum.');
  const storage = uploadStorage();
  const bucket = await storage.getBucket(BUCKET);
  if (bucket.error) {
    const created = await storage.createBucket(BUCKET, { public: false, fileSizeLimit: MAX, allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png'] });
    if (created.error && !(await storage.getBucket(BUCKET)).data) throw new Error('Stockage temporairement indisponible.');
  }
  const value: Ticket = { path: `incoming/${randomUUID()}`, name: name.slice(0, 200), mime, size, user, societe, expires: Date.now() + 2 * 60 * 60 * 1000 };
  const result = await storage.from(BUCKET).createSignedUploadUrl(value.path);
  if (result.error || !result.data) throw new Error('Impossible de préparer l’envoi. Réessayez.');
  const payload = Buffer.from(JSON.stringify(value)).toString('base64url');
  return { signedUrl: result.data.signedUrl, ticket: `${payload}.${signature(payload)}` };
}
export async function retrieveUpload(ticket: string, user: string | null, societe: string) {
  const value = readUploadTicket(ticket, user, societe);
  const result = await uploadStorage().from(BUCKET).download(value.path);
  if (result.error || !result.data || result.data.size !== value.size) throw new Error('Fichier incomplet. Réessayez l’envoi.');
  return { file: new File([await result.data.arrayBuffer()], value.name, { type: value.mime }), path: value.path };
}
export async function removeUpload(path: string) {
  await uploadStorage().from(BUCKET).remove([path]);
}
