import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { Db } from '../../prisma/prisma.types.js';
import type { RequestContext } from '../../common/decorators/index.js';

const SENSITIVE = /pass(word)?|token|secret|hash|authorization/i;

function redact(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([k, v]) => [
      k,
      SENSITIVE.test(k) ? '[REDACTED]' : redact(v, depth + 1),
    ]),
  );
}

export interface AuditEntry {
  action: string; // e.g. "booking.approved"
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
  actorLabel?: string; // for non-user actors: "system", "paystack", "customer"
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Never throws: audit failure must not break the business operation. Pass `db` to join a transaction. */
  async log(
    ctx: RequestContext | null | undefined,
    entry: AuditEntry,
    db: Db = this.prisma,
  ): Promise<void> {
    try {
      await db.auditLog.create({
        data: {
          actorId: ctx?.user?.id ?? null,
          actorLabel: ctx?.user
            ? `${ctx.user.firstName} ${ctx.user.lastName}`.trim()
            : (entry.actorLabel ?? 'anonymous'),
          action: entry.action,
          entityType: entry.entityType,
          entityId: entry.entityId ?? null,
          metadata: entry.metadata
            ? (redact(entry.metadata) as Prisma.InputJsonValue)
            : undefined,
          ipAddress: ctx?.ip ?? null,
          userAgent: ctx?.userAgent?.slice(0, 300) ?? null,
        },
      });
    } catch (err) {
      this.logger.error(
        `Failed to write audit log (${entry.action}): ${(err as Error).message}`,
      );
    }
  }
}
