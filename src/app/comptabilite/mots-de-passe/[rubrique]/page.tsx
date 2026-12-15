import Link from "next/link";
import { notFound } from "next/navigation";
import { getVaultConfig, isVaultCategory, requireVaultMember, VAULT_CATEGORIES } from "@/lib/accounting-vault";
import { VaultForms } from "../VaultForms";

export default async function VaultCategoryPage({ params }: { params: Promise<{ rubrique: string }> }) {
  const { rubrique } = await params;
  if (!isVaultCategory(rubrique)) notFound();
  await requireVaultMember();

  return (
    <div className="max-w-3xl space-y-5">
      <Link href="/comptabilite/mots-de-passe" className="text-sm text-brand-600">← Mots de passe</Link>
      <h1 className="text-2xl font-semibold">{VAULT_CATEGORIES[rubrique]}</h1>
      {(await getVaultConfig()) ? <VaultForms key={rubrique} category={rubrique} /> : (
        <p className="card p-5">Le coffre doit être configuré avant sa première utilisation.</p>
      )}
    </div>
  );
}
