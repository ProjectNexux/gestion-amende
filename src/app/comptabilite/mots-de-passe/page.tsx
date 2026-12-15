import Link from "next/link";
import { requireSociete } from "@/lib/auth";
import { getVaultConfig, getVaultKey, getVaultMember, VAULT_CATEGORIES } from "@/lib/accounting-vault";

import { VaultSetup } from "./VaultSetup";

export const dynamic = "force-dynamic";

export default async function VaultPage() {
  await requireSociete();
  const member = await getVaultMember();
  const configured = Boolean(await getVaultConfig());
  const available = configured && Boolean(member);
  const canSetup = Boolean(member && getVaultKey() && !configured);

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold">Mots de passe</h1>
      {canSetup && <VaultSetup />}
      {!available && !canSetup && (
        <p className="card p-5">
          {(!member && process.env.ACCOUNTING_VAULT_OWNER_ID) ? "Ce coffre est réservé au compte propriétaire habilité." : "Coffre verrouillé. Sa configuration est nécessaire avant utilisation."}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {Object.entries(VAULT_CATEGORIES).map(([category, label]) => available ? (
          <Link key={category} href={`/comptabilite/mots-de-passe/${category}`} className="card block p-5 font-medium hover:border-brand-300">
            {label}
          </Link>
        ) : (
          <div key={category} className="card p-5 font-medium text-slate-500">{label}</div>
        ))}
      </div>
    </div>
  );
}
