import {
  Controller,
  Get,
  Module,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../../common/decorators/index.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { PaystackModule } from '../paystack/paystack.module.js';
import { PaystackService } from '../paystack/paystack.service.js';
import { EmailModule } from '../email/email.module.js';
import { EmailService } from '../email/email.service.js';
import { WhatsAppModule } from '../whatsapp/whatsapp.module.js';
import { WhatsAppService } from '../whatsapp/whatsapp.service.js';
import { UploadsModule } from '../uploads/uploads.module.js';
import { UploadsService } from '../uploads/uploads.service.js';

@ApiTags('Health')
@Controller('health')
class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly paystack: PaystackService,
    private readonly email: EmailService,
    private readonly whatsapp: WhatsAppService,
    private readonly uploads: UploadsService,
  ) {}

  @Public()
  @SkipThrottle()
  @Get()
  @ApiOperation({
    summary:
      'Liveness + database check, and which integrations are configured (no secrets exposed)',
  })
  async check() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      throw new ServiceUnavailableException({
        status: 'error',
        database: 'down',
      });
    }
    return {
      status: 'ok',
      database: 'up',
      time: new Date().toISOString(),
      integrations: {
        paystack: this.paystack.mode, // "test" | "live" | "unconfigured"
        email: this.email.isConfigured() ? 'configured' : 'not configured',
        whatsapp: this.whatsapp.isConfigured()
          ? this.whatsapp.providerName
          : 'not configured',
        storage: this.uploads.isConfigured() ? 'configured' : 'not configured',
      },
    };
  }
}

@Module({
  imports: [PaystackModule, EmailModule, WhatsAppModule, UploadsModule],
  controllers: [HealthController],
})
export class HealthModule {}
