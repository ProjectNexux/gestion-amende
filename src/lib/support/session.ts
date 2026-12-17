import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";

const name = "core-workspace";
const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const ttl = 30 * 24 * 60 * 60;

// This module is server-only. Session issuance must never be exposed as a server action.
export async function endWorkspaceSession() {
  const jar = await cookies();
  const token = jar.get(name)?.value;
  jar.delete(name);
  if (token) await prisma.workspaceSession.deleteMany({ where: { digest: hash(token) } });
}

export async function startWorkspaceSession(userId: string, individual: boolean) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId },
    select: { societeId: true, societe: { select: { organizationId: true } } } });
  const jar = await cookies();
  const token = randomBytes(32).toString("base64url");
  await endWorkspaceSession();
  jar.delete("impersonatingFrom");
  await prisma.workspaceSession.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await prisma.workspaceSession.create({ data: {
    digest: hash(token), userId, individual, companyId: user.societeId,
    organizationId: user.societe.organizationId, expiresAt: new Date(Date.now() + ttl * 1000),
  } });
  jar.set(name, token, { httpOnly: true, path: "/", sameSite: "lax", maxAge: ttl,
    secure: process.env.NODE_ENV === "production" && !/^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(process.env.NEXT_PUBLIC_APP_URL || "") });
}

async function sessionAccount() {
  const jar = await cookies();
  const token = jar.get(name)?.value;
  if (!token) return null;
  const session = await prisma.workspaceSession.findUnique({
    where: { digest: hash(token) },
    select: { expiresAt: true, individual: true, companyId: true, organizationId: true, user: { select: {
      id: true, isActive: true, role: true, supportOwner: { select: { userId: true } }, societeId: true, displayPreference: true,
      organizationMember: { select: { disabledAt: true, organizationId: true, orgRole: true } },
      societe: { select: { nom: true, organizationId: true, disabledAt: true, archivedAt: true, displayStyle: true } },
    } } },
  });
  if (!session || session.expiresAt <= new Date()) return null;
  const u = session.user, c = u.societe, m = u.organizationMember;
  if (!u.isActive || (u.role === "admin" && c.organizationId && !m) || c.archivedAt || c.disabledAt || m?.disabledAt || (m && m.organizationId !== c.organizationId)
    || u.societeId !== session.companyId || c.organizationId !== session.organizationId) return null;
  return u;
}

// The original private session survives a client preview. A company name cannot restore an account.
export async function originalAdmin(company: string) {
  const u = await sessionAccount();
  return u?.role === "admin" && u.societe.nom === company ? { id: u.id } : null;
}

export async function workspaceIdentity() {
  const jar = await cookies();
  if (jar.has("impersonatingFrom")) return null;
  const u = await sessionAccount();
  if (!u) return null;
  const c = u.societe, m = u.organizationMember, admin = u.role === "admin";
  if (u.id !== jar.get("userId")?.value || c.nom !== jar.get("societe")?.value
    || (admin ? "admin" : "client") !== jar.get("role")?.value) return null;
  const support = u.supportOwner?.userId === u.id;
  return { id: u.id, companyId: u.societeId, org: c.organizationId, support,
    canStyle: admin && (m?.orgRole === "owner" || m?.orgRole === "admin"),
    pinned: u.displayPreference?.pinned ?? false, theme: u.displayPreference?.theme ?? "system",
    accent: c.displayStyle?.secondary ?? (admin ? "#3157d5" : "#0d9488") };
}
export type Identity = NonNullable<Awaited<ReturnType<typeof workspaceIdentity>>>;

