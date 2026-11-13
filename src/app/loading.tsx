import { Loader2 } from "lucide-react";

export default function Loading() {
  return (
    <div role="status" aria-live="polite" className="flex min-h-[50vh] flex-col items-center justify-center gap-3 p-8 text-slate-500">
      <Loader2 size={28} className="animate-spin text-brand-600" aria-hidden="true" />
      <p className="text-sm">Chargement de votre espace…</p>
    </div>
  );
}
