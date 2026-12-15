import { createCipheriv, createDecipheriv, randomBytes, createHash, timingSafeEqual } from "node:crypto";
import { notFound } from "next/navigation";
import { getUserId, isAdminSession } from "@/lib/auth";
import { verifyPassword } from "@/lib/password";
import { prisma } from "@/lib/prisma";

export const VAULT_CATEGORIES = {
  banque: "Banque",
  impots: "Accès impôts",
} as const;

export type VaultCategory = keyof typeof VAULT_CATEGORIES;

export function isVaultCategory(value: string): value is VaultCategory {
  return Object.hasOwn(VAULT_CATEGORIES, value);
}

export async function getVaultMember() {
  if (!process.env.ACCOUNTING_VAULT_OWNER_ID || !(await isAdminSession())) return null;
  const userId = await getUserId();
  if (userId !== process.env.ACCOUNTING_VAULT_OWNER_ID) return null;
  return prisma.organizationMember.findFirst({
    where: { userId, disabledAt: null, orgRole: "owner", user: { isActive: true, societe: { archivedAt: null, disabledAt: null } } },
    select: { id: true, organizationId: true, userId: true, user: { select: { passwordHash: true, societe: { select: { codeAcces: true, organizationId: true, isOrganizationHome: true } } } } },
  });
}

/** Accept exactly the owner's existing authentication method, never a fallback for a personal password. */
export function verifyVaultAccountPassword(member: NonNullable<Awaited<ReturnType<typeof getVaultMember>>>, input: string) {
  if (member.user.passwordHash) return verifyPassword(input, member.user.passwordHash);
  const home = member.user.societe;
  if (!home?.isOrganizationHome || home.organizationId !== member.organizationId || !home.codeAcces) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(input), digest(home.codeAcces));
}

export async function requireVaultMember() {
  const member = await getVaultMember();
  if (!member) notFound();
  return member;
}

export function getVaultKey() {
  const key = process.env.ACCOUNTING_VAULT_KEY;
  return key && /^[a-f0-9]{64}$/i.test(key) ? Buffer.from(key, "hex") : null;
}

export async function getVaultConfig() {
  const key = getVaultKey();
  const member = await getVaultMember();
  if (!key || !member) return null;
  const saved = await prisma.accountingVaultConfig.findUnique({ where: { organizationId: member.organizationId } });
  const passwordHash = saved?.ownerId === member.userId ? saved.passwordHash : !saved ? process.env.ACCOUNTING_VAULT_PASSWORD_HASH : null;
  if (!passwordHash || !/^[a-f0-9]{32}:[a-f0-9]{128}$/i.test(passwordHash)) return null;
  return { key, passwordHash };
}

export function encryptCredential(key: Buffer, context: string, username: string, password: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(context));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify({ username, password }), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64");
}

export function decryptCredential(key: Buffer, context: string, encoded: string): { username: string; password: string } {
  const data = Buffer.from(encoded, "base64");
  const decipher = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(data.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8"));
}
