"use client";

import { useActionState, useState } from "react";
import { inviteOrganizationMemberAction, type InviteMemberState } from "./actions";

export function InviteMemberForm() {
  const [state, formAction, pending] = useActionState(inviteOrganizationMemberAction, {} as InviteMemberState);
  const [copyMessage, setCopyMessage] = useState("");

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(state.setupUrl ?? "");
      setCopyMessage("Lien copié.");
    } catch {
      setCopyMessage("Sélectionnez le lien ci-dessus pour le copier.");
    }
  }

  return (
    <div className="space-y-4">
      {state.ok && (
        <div role="status" className="space-y-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
          <p>{state.emailSent ? "Invitation envoyée par e-mail. Vous pouvez aussi partager ce lien avec la personne invitée." : "Accès créé. L’e-mail n’a pas pu être envoyé : partagez ce lien avec la personne invitée."}</p>
          {state.setupUrl && <>
            <label className="block text-xs font-medium">Lien personnel d’invitation
              <input readOnly value={state.setupUrl} onFocus={(event) => event.target.select()} className="field mt-1 w-full text-xs" />
            </label>
            <button type="button" onClick={copyLink} className="btn-secondary text-xs">Copier le lien</button>
            <p className="text-xs">Valable 7 jours, utilisable une seule fois et réservé à l’adresse invitée.</p>
            {copyMessage && <p className="text-xs">{copyMessage}</p>}
          </>}
        </div>
      )}
      <form action={formAction} onSubmit={() => setCopyMessage("")} className="flex flex-wrap items-end gap-3">
        {state.error && <p role="alert" className="w-full rounded-lg border border-rose-200 bg-rose-50 p-2 text-xs text-rose-700">{state.error}</p>}
        <label className="block min-w-0 flex-1 basis-60">
          <span className="mb-1 block text-xs font-medium text-slate-600">Adresse e-mail de la personne</span>
          <input name="email" type="email" required className="field w-full text-sm" placeholder="prenom.nom@societe.fr" />
        </label>
        <input type="hidden" name="orgRole" value="admin" />
        <p className="self-center text-sm font-medium text-slate-700">Accès complet à votre espace partagé</p>
        <button type="submit" disabled={pending} className="btn-primary text-xs disabled:opacity-50">
          {pending ? "Création…" : "Inviter une personne"}
        </button>
        <p className="w-full text-xs text-slate-500">Une même adresse e-mail peut servir pour plusieurs comptes, avec un mot de passe différent par compte. La personne invitée retrouve les mêmes sociétés, dossiers, documents et scans que vous, y compris ceux déjà présents. Vos ajouts et modifications sont visibles par tous les membres après actualisation de la page. Vous pouvez désactiver un accès dans la liste des membres ci-dessous.</p>
      </form>
    </div>
  );
}
