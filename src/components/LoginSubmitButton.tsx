"use client";

import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";

export function LoginSubmitButton() {
  const { pending } = useFormStatus();

  return (
    <button type="submit" disabled={pending} aria-busy={pending}
      className="btn-primary flex w-full items-center justify-center gap-2 py-2.5 disabled:cursor-wait disabled:opacity-80">
      {pending && <Loader2 size={18} className="animate-spin" aria-hidden="true" />}
      <span role="status" aria-live="polite">{pending ? "Connexion en cours…" : "Se connecter"}</span>
    </button>
  );
}
