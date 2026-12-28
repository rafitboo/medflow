import { Prisma, Role } from "@prisma/client";

export interface AuditLogInput {
  actorId: string;
  actorRole: Role;
  entityType: string;
  entityId: string;
  action: string;
  reason?: string;
  beforeJson?: Prisma.InputJsonValue;
  afterJson?: Prisma.InputJsonValue;
}

export async function writeAuditLog(
  tx: Prisma.TransactionClient,
  input: AuditLogInput
) {
  return tx.auditLog.create({
    data: {
      actorId: input.actorId,
      actorRole: input.actorRole,
      entityType: input.entityType,
      entityId: input.entityId,
      action: input.action,
      reason: input.reason,
      beforeJson: input.beforeJson,
      afterJson: input.afterJson,
    },
  });
}
