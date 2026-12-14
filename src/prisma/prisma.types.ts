import type { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from './prisma.service.js';

/** Either the root client or an interactive-transaction client. */
export type Db = PrismaService | Prisma.TransactionClient;
