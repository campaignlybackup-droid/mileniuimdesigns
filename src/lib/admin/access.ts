import "server-only";
import { randomBytes } from "node:crypto";
import { db } from "@/lib/db/client";
import { withTransaction } from "@/lib/db/transaction";
import { hashPassword } from "@/lib/auth/password";
import { requirePermission, type StaffActor } from "@/lib/rbac";
import {
  ConflictError,
  ForbiddenError,
  LastOwnerError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";

export type StaffAccessRecord = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  roles: Array<{
    key: string;
    name: string;
    rank: number;
  }>;
};

export type StaffRoleOption = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  rank: number;
  isSystem: boolean;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

function mapUserRecord(u: {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  roles: Array<{ role: { key: string; name: string; rank: number } }>;
}): StaffAccessRecord {
  return {
    id: u.id,
    email: u.email,
    firstName: u.firstName,
    lastName: u.lastName,
    isActive: u.isActive,
    lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
    createdAt: u.createdAt.toISOString(),
    roles: u.roles.map((r) => ({
      key: r.role.key,
      name: r.role.name,
      rank: r.role.rank,
    })),
  };
}

/**
 * List all live staff accounts and available roles for the CMS access portal.
 */
export async function listStaffAccess(actor: StaffActor): Promise<{
  users: StaffAccessRecord[];
  roles: StaffRoleOption[];
}> {
  requirePermission(actor, "user.manage");

  const [users, roles] = await Promise.all([
    db.user.findMany({
      where: { deletedAt: null },
      orderBy: [{ createdAt: "asc" }],
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
        roles: {
          select: {
            role: {
              select: { key: true, name: true, rank: true },
            },
          },
        },
      },
    }),
    db.role.findMany({
      orderBy: { rank: "asc" },
      select: {
        id: true,
        key: true,
        name: true,
        description: true,
        rank: true,
        isSystem: true,
      },
    }),
  ]);

  return {
    users: users.map(mapUserRecord),
    roles,
  };
}

/**
 * Grant admin/staff access to an email address with the specified role.
 */
export async function createStaffAccess(
  actor: StaffActor,
  input: {
    email: string;
    roleKey: string;
    firstName?: string;
    lastName?: string;
    password?: string;
  },
): Promise<{ user: StaffAccessRecord; generatedPassword?: string }> {
  requirePermission(actor, "user.manage");

  const cleanEmail = normalizeEmail(String(input.email ?? ""));
  if (!EMAIL_RE.test(cleanEmail)) {
    throw new ValidationError("Please enter a valid email address.");
  }

  const roleKey = String(input.roleKey ?? "").trim();
  if (!roleKey) {
    throw new ValidationError("A role is required.");
  }

  if (roleKey === "owner" && !actor.roles.includes("owner")) {
    throw new ForbiddenError("Only an Owner can grant the Owner role.");
  }

  const role = await db.role.findUnique({ where: { key: roleKey } });
  if (!role) {
    throw new ValidationError(`Unknown role: ${roleKey}`);
  }

  const existing = await db.user.findFirst({
    where: { email: { equals: cleanEmail, mode: "insensitive" }, deletedAt: null },
    select: { id: true },
  });
  if (existing) {
    throw new ConflictError(
      "A staff account with this email already exists. Update their role or status below.",
    );
  }

  const suppliedPassword =
    typeof input.password === "string" && input.password.trim().length > 0
      ? input.password
      : undefined;

  if (suppliedPassword !== undefined && suppliedPassword.length < 12) {
    throw new ValidationError("Password must be at least 12 characters.");
  }

  const plaintext = suppliedPassword ?? randomBytes(24).toString("base64url");
  const passwordHash = await hashPassword(plaintext);

  const created = await withTransaction(async (tx) => {
    const u = await tx.user.create({
      data: {
        email: cleanEmail,
        passwordHash,
        firstName: (input.firstName ?? "").trim(),
        lastName: (input.lastName ?? "").trim(),
        isActive: true,
        passwordChangedAt: new Date(),
        totpRecoveryCodes: [],
      },
    });

    await tx.userRole.create({
      data: {
        userId: u.id,
        roleId: role.id,
        grantedByUserId: actor.userId,
      },
    });

    await tx.auditLog.create({
      data: {
        actorType: "staff",
        actorUserId: actor.userId,
        entity: "users",
        entityId: u.id,
        action: "user.create",
        summary: `Granted ${role.key} access to ${cleanEmail} via CMS Access Control`,
        after: { email: cleanEmail, role: role.key },
      },
    });

    return tx.user.findUniqueOrThrow({
      where: { id: u.id },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
        roles: {
          select: {
            role: { select: { key: true, name: true, rank: true } },
          },
        },
      },
    });
  });

  return {
    user: mapUserRecord(created),
    ...(suppliedPassword ? {} : { generatedPassword: plaintext }),
  };
}

/**
 * Update a staff user's role, active status, name, or password.
 */
export async function updateStaffAccess(
  actor: StaffActor,
  targetUserId: string,
  input: {
    roleKey?: string;
    isActive?: boolean;
    firstName?: string;
    lastName?: string;
    password?: string;
    generatePassword?: boolean;
  },
): Promise<{ user: StaffAccessRecord; generatedPassword?: string }> {
  requirePermission(actor, "user.manage");

  const target = await db.user.findFirst({
    where: { id: targetUserId, deletedAt: null },
    include: {
      roles: {
        include: { role: true },
      },
    },
  });

  if (!target) {
    throw new NotFoundError("Staff account not found.");
  }

  const currentRoleKeys = target.roles.map((r) => r.role.key);
  const targetIsOwner = currentRoleKeys.includes("owner");

  if (targetIsOwner && !actor.roles.includes("owner")) {
    throw new ForbiddenError("Only an Owner can modify an Owner account.");
  }

  if (input.roleKey === "owner" && !actor.roles.includes("owner")) {
    throw new ForbiddenError("Only an Owner can assign the Owner role.");
  }

  if (targetUserId === actor.userId && input.isActive === false) {
    throw new ForbiddenError("You cannot deactivate your own account.");
  }

  const losesOwner =
    targetIsOwner &&
    (input.isActive === false ||
      (typeof input.roleKey === "string" && input.roleKey !== "owner"));

  if (losesOwner) {
    const otherActiveOwners = await db.user.count({
      where: {
        id: { not: targetUserId },
        deletedAt: null,
        isActive: true,
        roles: { some: { role: { key: "owner" } } },
      },
    });
    if (otherActiveOwners === 0) {
      throw new LastOwnerError("Cannot deactivate or demote the last active Owner.");
    }
  }

  let nextRole: { id: string; key: string } | null = null;
  if (typeof input.roleKey === "string" && input.roleKey.trim().length > 0) {
    const role = await db.role.findUnique({
      where: { key: input.roleKey.trim() },
      select: { id: true, key: true },
    });
    if (!role) {
      throw new ValidationError(`Unknown role: ${input.roleKey}`);
    }
    nextRole = role;
  }

  let nextPasswordHash: string | undefined;
  let generatedPassword: string | undefined;
  if (input.generatePassword === true) {
    generatedPassword = randomBytes(24).toString("base64url");
    nextPasswordHash = await hashPassword(generatedPassword);
  } else if (input.password !== undefined) {
    if (typeof input.password !== "string" || input.password.trim().length === 0 || input.password.length < 12) {
      throw new ValidationError("Password must be at least 12 characters.");
    }
    nextPasswordHash = await hashPassword(input.password);
  }

  const updated = await withTransaction(async (tx) => {
    await tx.user.update({
      where: { id: targetUserId },
      data: {
        ...(typeof input.firstName === "string" ? { firstName: input.firstName.trim() } : {}),
        ...(typeof input.lastName === "string" ? { lastName: input.lastName.trim() } : {}),
        ...(typeof input.isActive === "boolean" ? { isActive: input.isActive } : {}),
        ...(nextPasswordHash
          ? {
              passwordHash: nextPasswordHash,
              passwordChangedAt: new Date(),
              failedLoginCount: 0,
              lockedUntil: null,
            }
          : {}),
      },
    });

    if (nextRole) {
      await tx.userRole.deleteMany({ where: { userId: targetUserId } });
      await tx.userRole.create({
        data: {
          userId: targetUserId,
          roleId: nextRole.id,
          grantedByUserId: actor.userId,
        },
      });
    }

    if (input.isActive === false) {
      await tx.session.updateMany({
        where: { userId: targetUserId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    await tx.auditLog.create({
      data: {
        actorType: "staff",
        actorUserId: actor.userId,
        entity: "users",
        entityId: targetUserId,
        action: "user.update",
        summary: `Updated staff access for ${target.email}`,
        before: {
          isActive: target.isActive,
          roles: currentRoleKeys,
        },
        after: {
          isActive: input.isActive ?? target.isActive,
          roles: nextRole ? [nextRole.key] : currentRoleKeys,
          ...(nextPasswordHash ? { passwordReset: true } : {}),
        },
      },
    });

    return tx.user.findUniqueOrThrow({
      where: { id: targetUserId },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
        roles: {
          select: {
            role: { select: { key: true, name: true, rank: true } },
          },
        },
      },
    });
  });

  return {
    user: mapUserRecord(updated),
    ...(generatedPassword ? { generatedPassword } : {}),
  };
}

/**
 * Revoke a staff member's access (soft-delete + revoke active sessions).
 */
export async function revokeStaffAccess(
  actor: StaffActor,
  targetUserId: string,
): Promise<void> {
  requirePermission(actor, "user.manage");

  if (targetUserId === actor.userId) {
    throw new ForbiddenError("You cannot revoke your own access.");
  }

  const target = await db.user.findFirst({
    where: { id: targetUserId, deletedAt: null },
    include: {
      roles: {
        include: { role: true },
      },
    },
  });

  if (!target) {
    throw new NotFoundError("Staff account not found.");
  }

  const currentRoleKeys = target.roles.map((r) => r.role.key);
  const targetIsOwner = currentRoleKeys.includes("owner");

  if (targetIsOwner && !actor.roles.includes("owner")) {
    throw new ForbiddenError("Only an Owner can revoke an Owner account.");
  }

  if (targetIsOwner) {
    const otherActiveOwners = await db.user.count({
      where: {
        id: { not: targetUserId },
        deletedAt: null,
        isActive: true,
        roles: { some: { role: { key: "owner" } } },
      },
    });
    if (otherActiveOwners === 0) {
      throw new LastOwnerError("Cannot revoke the last active Owner.");
    }
  }

  await withTransaction(async (tx) => {
    await tx.user.update({
      where: { id: targetUserId },
      data: {
        deletedAt: new Date(),
        isActive: false,
      },
    });

    await tx.session.updateMany({
      where: { userId: targetUserId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await tx.auditLog.create({
      data: {
        actorType: "staff",
        actorUserId: actor.userId,
        entity: "users",
        entityId: targetUserId,
        action: "user.revoke",
        summary: `Revoked staff access for ${target.email}`,
        before: {
          email: target.email,
          roles: currentRoleKeys,
          isActive: target.isActive,
        },
      },
    });
  });
}
