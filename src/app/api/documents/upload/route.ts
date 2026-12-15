import { NextRequest, NextResponse } from 'next/server';
import { requireSociete, getUserId } from '@/lib/auth';
import { prepareUpload } from '@/lib/document-upload-storage';
export async function POST(req: NextRequest) {
  const societe = await requireSociete();
  const user = await getUserId();
  try {
    const body = await req.json();
    if (typeof body.name !== 'string') throw new Error('Nom de fichier invalide.');
    return NextResponse.json(await prepareUpload(body.name, body.mime, body.size, user, societe));
  } catch {
    return NextResponse.json({ error: 'Impossible de préparer l’envoi. Vérifiez le format (PDF, JPG, PNG), la taille (25 Mo maximum), puis réessayez.' }, { status: 400 });
  }
}
