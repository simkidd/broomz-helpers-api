import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Logger,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  type RawBodyRequest,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { Prisma, WebhookStatus } from '../../generated/prisma/client.js';
import {
  CurrentUser,
  Ctx,
  Public,
  Roles,
  type AuthUser,
  type RequestContext,
} from '../../common/decorators/index.js';
import { ADMIN_ROLES, MANAGEMENT_ROLES } from '../../common/roles.js';
import { sha256 } from '../../common/utils/crypto.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { PaystackService } from '../paystack/paystack.service.js';
import {
  CreateRefundDto,
  InitializePaymentDto,
  PaymentQueryDto,
} from './dto/payment.dto.js';
import { PaymentsService } from './payments.service.js';

@ApiTags('Payments')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('initialize')
  @ApiOperation({
    summary:
      'Start a Paystack checkout for a booking. Amount is computed server-side from the approved quotation.',
  })
  initialize(
    @Body() dto: InitializePaymentDto,
    @CurrentUser() user: AuthUser | undefined,
    @Ctx() ctx: RequestContext,
  ) {
    return this.payments.initialize(dto, user, ctx);
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('verify/:reference')
  @ApiOperation({
    summary:
      'Verify a payment with Paystack (server-to-server) and return the verified result. Call this after the Paystack redirect.',
  })
  verify(@Param('reference') reference: string) {
    return this.payments.verifyByReference(reference);
  }
}

@ApiTags('Payments (admin)')
@ApiBearerAuth()
@Roles(...MANAGEMENT_ROLES)
@Controller('admin/payments')
export class AdminPaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get()
  @ApiOperation({ summary: 'Transactions with status, booking and balances' })
  list(@Query() q: PaymentQueryDto) {
    return this.payments.list(q);
  }

  @Get('provider-status')
  @ApiOperation({
    summary: 'Is Paystack configured, and in test or live mode?',
  })
  providerStatus() {
    return this.payments.status();
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.payments.get(id);
  }

  @Post(':id/refunds')
  @Roles(...ADMIN_ROLES)
  @ApiOperation({
    summary: 'Initiate a (partial) refund through Paystack and track it',
  })
  refund(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateRefundDto,
    @Ctx() ctx: RequestContext,
  ) {
    return this.payments.createRefund(id, dto, ctx);
  }
}

@ApiTags('Paystack')
@Controller('paystack')
export class PaystackWebhookController {
  private readonly logger = new Logger('PaystackWebhook');

  constructor(
    private readonly paystack: PaystackService,
    private readonly payments: PaymentsService,
    private readonly prisma: PrismaService,
  ) {}

  @Public()
  @SkipThrottle()
  @HttpCode(200)
  @Post('webhook')
  @ApiOperation({
    summary:
      'Paystack webhook (signature-verified, idempotent). Configure this URL in the Paystack dashboard.',
  })
  async webhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-paystack-signature') signature?: string,
  ) {
    if (!this.paystack.verifyWebhookSignature(req.rawBody, signature)) {
      this.logger.warn('Rejected webhook with invalid signature');
      throw new UnauthorizedException('Invalid signature');
    }
    const event = req.body as { event: string; data: Record<string, any> };
    const data = event.data ?? {};
    const eventKey =
      event.event.startsWith('charge.') || event.event.startsWith('refund.')
        ? `${event.event}:${data.id ?? data.reference ?? data.transaction_reference}`
        : `${event.event}:${sha256(req.rawBody!.toString('utf8'))}`;

    // Idempotency: the unique (provider, eventKey) row decides who processes an event.
    let record;
    try {
      record = await this.prisma.webhookEvent.create({
        data: {
          provider: 'paystack',
          eventKey,
          eventType: event.event,
          payload: event as unknown as Prisma.InputJsonValue,
        },
      });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      ) {
        const existing = await this.prisma.webhookEvent.findUniqueOrThrow({
          where: { provider_eventKey: { provider: 'paystack', eventKey } },
        });
        if (
          existing.status === WebhookStatus.PROCESSED ||
          existing.status === WebhookStatus.IGNORED
        )
          return { received: true, duplicate: true };
        record = existing; // earlier attempt failed — retry it
      } else throw e;
    }

    try {
      let status: WebhookStatus = WebhookStatus.PROCESSED;
      if (event.event === 'charge.success') {
        // Never trust the payload alone — re-verify with Paystack.
        await this.payments
          .verifyAndApply(String(data.reference), 'webhook')
          .catch((err) => {
            if (err instanceof NotFoundException)
              status = WebhookStatus.IGNORED; // not one of our payments
            else throw err;
          });
      } else if (
        event.event === 'refund.processed' ||
        event.event === 'refund.failed' ||
        event.event === 'refund.pending'
      ) {
        const found = await this.payments.applyRefundEvent(event.event, data);
        if (!found) status = WebhookStatus.IGNORED;
      } else {
        status = WebhookStatus.IGNORED;
      }
      await this.prisma.webhookEvent.update({
        where: { id: record.id },
        data: { status, processedAt: new Date(), error: null },
      });
      return { received: true };
    } catch (err) {
      await this.prisma.webhookEvent.update({
        where: { id: record.id },
        data: {
          status: WebhookStatus.FAILED,
          error: (err as Error).message.slice(0, 500),
        },
      });
      this.logger.error(
        `Webhook ${eventKey} failed: ${(err as Error).message}`,
      );
      throw err; // non-2xx makes Paystack retry
    }
  }
}
