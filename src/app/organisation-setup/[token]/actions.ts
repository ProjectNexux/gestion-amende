"use server";

import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import { hashPassword, verifyPassword } from "@/lib/password";
import { logOrganizationActivity } from "@/lib/org-scope";

export async function acceptOrganizationInvitationAction(token: string, fd: FormData) {
  const prenom = ((fd.get("prenom") as string) ?? "").trim();
  const nom = ((fd.get("nom") as string) ?? "").trim();
  const password = (fd.get("password") as string) ?? "";
  const confirmation = (fd.get("confirmation") as string) ?? "";

  const invitation = await prisma.organizationInvitation.findUnique({ where: { token } });
  if (invitation?.acceptedAt) redirect("/login?setup=1");
  if (!invitation || invitation.expiresAt.getTime() <= Date.now()) redirect(`/organisation-setup/${token}`);

  if (!prenom || !nom) {
    redirect(`/organisation-setup/${token}?error=name`);
  }
  if (password.length < 8) {
    redirect(`/organisation-setup/${token}?error=length`);
  }
  if (password !== confirmation) {
    redirect(`/organisation-setup/${token}?error=mismatch`);
  }

  const existingUsers = await prisma.user.findMany({
    where: { email: { equals: invitation.email, mode: "insensitive" } },
    select: { passwordHash: true },
  });
  if (existingUsers.some((user) => user.passwordHash && verifyPassword(password, user.passwordHash))) {
    redirect(`/organisation-setup/${token}?error=password-used`);
  }

  const homeSociete = await prisma.societe.findFirst({ where: { organizationId: invitation.organizationId, isOrganizationHome: true } });
  if (!homeSociete) redirect(`/organisation-setup/${token}?error=unavailable`);

  const accepted = await prisma.$transaction(async (tx) => {
    // Claim the invitation in the same transaction as account creation.
    const claimed = await tx.organizationInvitation.updateMany({
      where: { id: invitation.id, token, acceptedAt: null, expiresAt: { gt: new Date() } },
      data: { acceptedAt: new Date() },
    });
    if (claimed.count !== 1) return false;

    await tx.user.create({
      data: {
        societeId: homeSociete.id,
        prenom,
        nom,
        email: invitation.email,
        role: "admin",
        isActive: true,
        passwordHash: hashPassword(password),
        organizationMember: {
          create: { organizationId: invitation.organizationId, orgRole: invitation.orgRole },
        },
      },
    });
    return true;
  });

  if (!accepted) redirect(`/organisation-setup/${token}`);

  await logOrganizationActivity(invitation.organizationId, "invitation_acceptee", `${prenom} ${nom} (${invitation.email}) a rejoint l'organisation`);

  redirect("/login?setup=1");
}
