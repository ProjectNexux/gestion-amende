import Link from "next/link";
import { ArrowRight, FolderOpen, Landmark, LockKeyhole, ReceiptEuro } from "lucide-react";
import { requireSociete } from "@/lib/auth";

export default async function ComptabilitePage() {
  await requireSociete();

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Comptabilité</h1>
      <div className="grid gap-4 sm:grid-cols-2">
        {[
          { href: "/comptabilite/factures", label: "Factures", icon: ReceiptEuro },
          { href: "/comptabilite/impots", label: "Impôts", icon: Landmark },
          { href: "/comptabilite/documents-clients", label: "Documents clients · Kbis et RIB", icon: FolderOpen },
          { href: "/comptabilite/mots-de-passe", label: "Mots de passe", icon: LockKeyhole },
        ].map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href} className="card flex items-center gap-3 p-5 hover:border-brand-300">
            <Icon size={20} className="text-brand-600" />
            <span className="flex-1 font-medium">{label}</span>
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        ))}
      </div>
    </div>
  );
}
