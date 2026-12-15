import Link from "next/link";
import { requireSociete } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ClientDriverForm } from "./ClientDriverForm";
export const dynamic = "force-dynamic";
export default async function ClientDriversPage() {
  const societe = await requireSociete();
  const drivers = await prisma.conducteur.findMany({ where: { societe }, orderBy: [{ nom: "asc" }, { prenom: "asc" }], select: { id: true, nom: true, prenom: true, numPermis: true } });
  return <div className="space-y-5">
    <h1 className="text-2xl font-semibold">Mes conducteurs</h1>
    <p className="text-slate-600">Renseignez les conducteurs de votre société. Sur chaque contravention reçue, vous pourrez choisir le conducteur concerné ou en ajouter un directement.</p>
    <Link href="/client/contraventions" className="btn-secondary">Mes contraventions</Link>
    <details className="card p-5"><summary className="cursor-pointer font-semibold text-teal-700">Ajouter un conducteur</summary><div className="mt-4"><ClientDriverForm /></div></details>
    <h2 className="font-semibold">Conducteurs enregistrés ({drivers.length})</h2>
    {!drivers.length && <p className="card p-5 text-slate-500">Aucun conducteur enregistré. Ajoutez votre premier conducteur ci-dessus.</p>}
    <div className="grid gap-3 sm:grid-cols-2">{drivers.map(driver => <Link className="card block p-5 hover:border-teal-300" href={`/client/conducteurs/${driver.id}`} key={driver.id}><p className="font-semibold">{driver.prenom} {driver.nom}</p><p className="text-sm text-slate-500">{driver.numPermis ? `Permis : ${driver.numPermis}` : "Permis à compléter"}</p><p className="mt-2 text-sm text-teal-700">Compléter ou modifier la fiche →</p></Link>)}</div>
  </div>;
}
