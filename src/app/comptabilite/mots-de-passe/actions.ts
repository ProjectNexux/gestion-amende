"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { hashPassword, verifyPassword } from "@/lib/password";
import { decryptCredential, encryptCredential, getVaultConfig, getVaultKey, getVaultMember, isVaultCategory, verifyVaultAccountPassword } from "@/lib/accounting-vault";

export type VaultListing = {
  clients: { id: string; nom: string }[];
  entries: { id: string; label: string; societeId: string }[];
};

export type VaultResult = { error?: string; saved?: boolean; listing?: VaultListing; secret?: { username: string; password: string } };

export async function submitVault(category: string, operation: "list" | "add" | "reveal", credentialId: string | null, data: FormData): Promise<VaultResult> {
  const config = await getVaultConfig();
  if (!config || !isVaultCategory(category)) return { error: "Coffre indisponible." };
  const member = await getVaultMember();
  if (!member) return { error: "Accès refusé." };

  const accountPassword = data.get("accountPassword");
  const vaultPassword = data.get("vaultPassword");
  if (typeof accountPassword !== "string" || typeof vaultPassword !== "string" ||
    !accountPassword || !vaultPassword || accountPassword.length > 512 || vaultPassword.length > 512) {
    return { error: "Saisissez les deux mots de passe." };
  }

  const now = new Date();
  const claim = await prisma.organizationMember.updateMany({
    where: {
      id: member.id, disabledAt: null, orgRole: "owner",
      OR: [{ vaultAttemptAt: null }, { vaultAttemptAt: { lt: new Date(now.getTime() - 5000) } }],
    },
    data: { vaultAttemptAt: now },
  });
  if (!claim.count) return { error: "Attendez quelques secondes avant de réessayer." };
  if (!verifyVaultAccountPassword(member, accountPassword) || !verifyPassword(vaultPassword, config.passwordHash)) {
    return { error: "Vérification refusée." };
  }
  if (verifyPassword(accountPassword, config.passwordHash)) {
    return { error: "Le mot de passe du coffre doit être différent de celui de votre compte." };
  }

  const organizationId = member.organizationId;
  const clientScope = { organizationId, archivedAt: null, disabledAt: null, isOrganizationHome: false };
  try {
    if (operation === "list") {
      const clients = await prisma.societe.findMany({
        where: clientScope, orderBy: { nom: "asc" }, select: { id: true, nom: true },
      });
      const entries = await prisma.accountingCredential.findMany({
        where: { organizationId, category, societeId: { in: clients.map(({ id }) => id) } },
        orderBy: { label: "asc" }, select: { id: true, label: true, societeId: true },
      });
      return { listing: { clients, entries } };
    }

    if (operation === "reveal" && credentialId) {
      const entry = await prisma.accountingCredential.findFirst({ where: { id: credentialId, organizationId, category } });
      if (!entry || !(await prisma.societe.findFirst({ where: { ...clientScope, id: entry.societeId }, select: { id: true } }))) {
        return { error: "Accès introuvable." };
      }
      const secret = decryptCredential(config.key, JSON.stringify([organizationId, category, entry.id, entry.societeId]), entry.ciphertext);
      await prisma.organizationAudit.create({
        data: { organizationId, action: "coffre_consultation", details: entry.id, acteur: member.userId },
      });
      return { secret };
    }

    if (operation !== "add") return { error: "Opération invalide." };

    const societeId = data.get("societeId");
    const label = data.get("label");
    const username = data.get("username");
    const password = data.get("password");
    if (typeof societeId !== "string" || typeof label !== "string" || !label.trim() || label.length > 120 ||
        typeof username !== "string" || !username.trim() || username.length > 512 ||
        typeof password !== "string" || !password || password.length > 1024) {
      return { error: "Vérifiez les informations saisies." };
    }
    if (!(await prisma.societe.findFirst({ where: { ...clientScope, id: societeId }, select: { id: true } }))) {
      return { error: "Société introuvable." };
    }
    const id = randomUUID();
    const ciphertext = encryptCredential(config.key, JSON.stringify([organizationId, category, id, societeId]), username, password);
    await prisma.$transaction([
      prisma.accountingCredential.create({ data: { id, organizationId, category, societeId, label: label.trim(), ciphertext } }),
      prisma.organizationAudit.create({ data: { organizationId, action: "coffre_ajout", details: id, acteur: member.userId } }),
    ]);
    revalidatePath(`/comptabilite/mots-de-passe/${category}`);
    return { saved: true };
  } catch {
    return { error: "Opération impossible. Réessayez dans quelques instants." };
  }
}

/** First initialization only. Existing keys, hashes and credentials cannot be reset here. */
export async function setupVault(data: FormData): Promise<{ error?: string; saved?: boolean }> {
  const member = await getVaultMember();
  if (!member || !getVaultKey()) return { error: "Configuration indisponible." };
  const account = data.get("accountPassword"), password = data.get("vaultPassword"), confirmation = data.get("confirmation");
  if (typeof account !== "string" || !account || account.length > 512 || typeof password !== "string" || password.length < 12 || password.length > 512 || password !== confirmation) {
    return { error: "Choisissez un mot de passe d’au moins 12 caractères et confirmez-le à l’identique." };
  }
  const now = new Date();
  const claim = await prisma.organizationMember.updateMany({
    where: { id: member.id, disabledAt: null, orgRole: "owner", OR: [{ vaultAttemptAt: null }, { vaultAttemptAt: { lt: new Date(now.getTime() - 5000) } }] },
    data: { vaultAttemptAt: now },
  });
  if (!claim.count) return { error: "Attendez quelques secondes avant de réessayer." };
  if (!verifyVaultAccountPassword(member, account)) return { error: "Le mot de passe du compte est incorrect." };
  if (verifyVaultAccountPassword(member, password)) return { error: "Le mot de passe du coffre doit être différent de celui du compte." };
  if (await getVaultConfig()) return { error: "Ce coffre est déjà configuré." };
  try {
    await prisma.$transaction([
      prisma.accountingVaultConfig.create({ data: { organizationId: member.organizationId, ownerId: member.userId, passwordHash: hashPassword(password) } }),
      prisma.organizationAudit.create({ data: { organizationId: member.organizationId, action: "coffre_configuration", acteur: member.userId } }),
    ]);
    revalidatePath("/comptabilite/mots-de-passe");
    return { saved: true };
  } catch { return { error: "Configuration impossible ou coffre déjà configuré. Actualisez la page." }; }
}
