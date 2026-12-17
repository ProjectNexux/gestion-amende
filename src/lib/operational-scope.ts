import type { Prisma } from "@prisma/client"

// These primary keys were verified against the admin directory. A company with
// a similar name, a new ID, or a filename containing "test" stays operational.
export const isolatedClients = [
  "cmtip3g340000q2s0za65wj2u",
  "cmt7djcuc0002rjvnwix6ck2g",
  "cmt7djc9t0001rjvn9kwa7xm4",
]
export const isIsolatedClient = (id: string) => isolatedClients.includes(id)
const qaFiles = ["note-diverse-e2e-test2b.pdf", "note-diverse-e2e-test2.pdf", "qa-test-doc.pdf"]

export type OperationalScope = {
  societe: { in: string[] }
  NOT?: { id: { in: string[] } }
}

// Read-only. The shared reception account can own a scan while its record
// belongs to a different company. Exclude both ends of those specific links.
export async function operationalScope(db: Prisma.TransactionClient, organizationId: string): Promise<OperationalScope> {
  const members = await db.societe.findMany({ where: { organizationId }, select: { id: true, nom: true, isOrganizationHome: true } })
  const live = members.filter(c => !isIsolatedClient(c.id))
  const scope: OperationalScope = { societe: { in: live.map(c => c.nom) } }
  const tests = members.filter(c => isIsolatedClient(c.id)).map(c => c.nom)
  if (!tests.length) return scope
  const owner = { societe: { in: tests } }
  const [letters, fines, candidates] = await Promise.all([
    db.courrier.findMany({ where: owner, select: { id: true } }),
    db.contravention.findMany({ where: owner, select: { id: true } }),
    db.emailScan.findMany({
      where: {
        societe: scope.societe,
        fileName: { in: qaFiles },
        receivedAt: { gte: new Date("2026-09-23T00:00:00+02:00"), lt: new Date("2026-09-24T00:00:00+02:00") },
      }, select: { id: true, societe: true, fileName: true, courrierId: true, contraventionId: true },
    }),
  ])
  const hidden = new Set([...letters, ...fines].map(r => r.id))
  // A dated QA attachment can also be an unclassified scan outside the home
  // inbox. Only that exact unassigned QA sample is eligible in that case.
  const homeNames = live.filter(c => c.isOrganizationHome).map(c => c.nom)
  const home = { societe: { in: homeNames } }
  const sources = candidates.filter(s => homeNames.includes(s.societe) || s.fileName === "qa-test-doc.pdf")
  const ids = sources.flatMap(s => [s.courrierId, s.contraventionId].filter((v): v is string => !!v))
  const protectedLinks = new Set<string>()
  if (ids.length) {
    const where = { societe: scope.societe, id: { in: ids } }
    const [linked, linkedFines] = await Promise.all([
      db.courrier.findMany({ where, select: { id: true, societe: true } }),
      db.contravention.findMany({ where, select: { id: true } }),
    ])
    for (const r of linked) {
      if (home.societe.in.includes(r.societe)) hidden.add(r.id)
      else protectedLinks.add(r.id)
    }
    for (const r of linkedFines) protectedLinks.add(r.id)
  }
  for (const r of sources) {
    if ([r.courrierId, r.contraventionId].some(id => id && protectedLinks.has(id))) continue
    if (r.fileName === "qa-test-doc.pdf" || ((!r.courrierId || hidden.has(r.courrierId)) && (!r.contraventionId || hidden.has(r.contraventionId)))) hidden.add(r.id)
  }
  if (hidden.size) {
    const links = { in: [...hidden] }
    const scans = await db.emailScan.findMany({
      where: { societe: scope.societe, OR: [{ courrierId: links }, { contraventionId: links }] }, select: { id: true },
    })
    for (const s of scans) hidden.add(s.id)
    scope.NOT = { id: { in: [...hidden] } }
  }
  return scope
}
