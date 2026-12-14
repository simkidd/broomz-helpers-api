import { RoleName } from '../generated/prisma/client.js';

/** Any back-office account. */
export const STAFF_ROLES: RoleName[] = [RoleName.SUPER_ADMIN, RoleName.ADMIN, RoleName.OPERATIONS_MANAGER, RoleName.STAFF];
/** Run day-to-day operations: bookings, scheduling, customers, enquiries, payments (read). */
export const MANAGEMENT_ROLES: RoleName[] = [RoleName.SUPER_ADMIN, RoleName.ADMIN, RoleName.OPERATIONS_MANAGER];
/** Configure the business: catalogue, settings, users, refunds, audit logs. */
export const ADMIN_ROLES: RoleName[] = [RoleName.SUPER_ADMIN, RoleName.ADMIN];

export const ROLE_RANK: Record<RoleName, number> = {
  SUPER_ADMIN: 4,
  ADMIN: 3,
  OPERATIONS_MANAGER: 2,
  STAFF: 1,
  CUSTOMER: 0,
};

export const isManagement = (r: RoleName) => MANAGEMENT_ROLES.includes(r);
