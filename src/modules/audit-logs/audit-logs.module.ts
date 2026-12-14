import { Global, Module } from '@nestjs/common';
import { AuditService } from './audit.service.js';
import { AuditLogsController } from './audit-logs.controller.js';

@Global()
@Module({ controllers: [AuditLogsController], providers: [AuditService], exports: [AuditService] })
export class AuditLogsModule {}
