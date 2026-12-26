import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { validateEnv, type Env } from './config/env.validation.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { AuditLogsModule } from './modules/audit-logs/audit-logs.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { AvailabilityModule } from './modules/availability/availability.module.js';
import { BookingsModule } from './modules/bookings/bookings.module.js';
import { CustomersModule } from './modules/customers/customers.module.js';
import { DashboardModule } from './modules/dashboard/dashboard.module.js';
import { EnquiriesModule } from './modules/enquiries/enquiries.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { PaystackModule } from './modules/paystack/paystack.module.js';
import { ProductsModule } from './modules/products/products.module.js';
import { ProductOrdersModule } from './modules/product-orders/product-orders.module.js';
import { PortfolioModule } from './modules/portfolio/portfolio.module.js';
import { RolesModule } from './modules/roles/roles.module.js';
import { SchedulingModule } from './modules/scheduling/scheduling.module.js';
import { ServiceCategoriesModule } from './modules/service-categories/service-categories.module.js';
import { ServicesModule } from './modules/services/services.module.js';
import { SettingsModule } from './modules/settings/settings.module.js';
import { StaffModule } from './modules/staff/staff.module.js';
import { TestimonialsModule } from './modules/testimonials/testimonials.module.js';
import { UploadsModule } from './modules/uploads/uploads.module.js';
import { UsersModule } from './modules/users/users.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
      cache: true,
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        throttlers: [
          {
            ttl:
              (config.get('THROTTLE_TTL_SECONDS', { infer: true }) ?? 60) *
              1000,
            limit: config.get('THROTTLE_LIMIT', { infer: true }) ?? 120,
          },
        ],
        // Rate limiting is switched off only for the automated test run.
        skipIf: () => config.get('NODE_ENV', { infer: true }) === 'test',
      }),
    }),
    ScheduleModule.forRoot(),
    PrismaModule,
    AuditLogsModule,
    SettingsModule,
    NotificationsModule,
    AuthModule,
    UsersModule,
    RolesModule,
    CustomersModule,
    StaffModule,
    ServiceCategoriesModule,
    ServicesModule,
    ProductsModule,
    ProductOrdersModule,
    PortfolioModule,
    TestimonialsModule,
    AvailabilityModule,
    SchedulingModule,
    BookingsModule,
    PaystackModule,
    PaymentsModule,
    EnquiriesModule,
    UploadsModule,
    DashboardModule,
    HealthModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
