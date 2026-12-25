import { BadRequestException, Injectable } from '@nestjs/common';
import type { BusinessSettings } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { Db } from '../../prisma/prisma.types.js';
import { AuditService } from '../audit-logs/audit.service.js';
import type { RequestContext } from '../../common/decorators/index.js';
import type { UpdateSettingsDto } from './dto/settings.dto.js';

const CACHE_MS = 30_000;

@Injectable()
export class SettingsService {
  private cache?: { value: BusinessSettings; at: number };

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async get(db: Db = this.prisma): Promise<BusinessSettings> {
    if (
      db === this.prisma &&
      this.cache &&
      Date.now() - this.cache.at < CACHE_MS
    )
      return this.cache.value;
    const value = await db.businessSettings.upsert({
      where: { key: 'default' },
      update: {},
      create: { key: 'default' },
    });
    if (db === this.prisma) this.cache = { value, at: Date.now() };
    return value;
  }

  /** Safe-to-expose subset for the public website. */
  async getPublic() {
    const s = await this.get();
    return {
      businessName: s.businessName,
      brandName: s.brandName,
      tagline: s.tagline,
      phones: s.phones,
      instagramHandle: s.instagramHandle,
      tiktokHandle: s.tiktokHandle,
      contactEmail: s.contactEmail,
      address: s.address,
      whatsappNumber: s.whatsappNumber,
      timezone: s.timezone,
      currency: s.currency,
      minNoticeHours: s.minNoticeHours,
      maxAdvanceDays: s.maxAdvanceDays,
      bankAccount:
        s.bankName && s.bankAccountName && s.bankAccountNumber
          ? {
              bankName: s.bankName,
              accountName: s.bankAccountName,
              accountNumber: s.bankAccountNumber,
            }
          : null,
    };
  }

  async update(dto: UpdateSettingsDto, ctx: RequestContext) {
    if (dto.timezone) {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: dto.timezone });
      } catch {
        throw new BadRequestException(`Unknown timezone: ${dto.timezone}`);
      }
    }
    await this.get();
    const updated = await this.prisma.businessSettings.update({
      where: { key: 'default' },
      data: dto,
    });
    this.cache = { value: updated, at: Date.now() };
    await this.audit.log(ctx, {
      action: 'settings.updated',
      entityType: 'BusinessSettings',
      entityId: updated.id,
      metadata: { changes: dto },
    });
    return updated;
  }
}
