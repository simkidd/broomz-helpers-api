# Database

PostgreSQL via Prisma 7 (driver adapter `@prisma/adapter-pg`). Tested on PostgreSQL 16; works on Neon.

## Neon
1. Create a project; copy two connection strings:
   * **Pooled** (host contains `-pooler`) → `DATABASE_URL` (used by the running app).
   * **Direct** → `DIRECT_URL` (used by `prisma migrate`; `prisma.config.ts` prefers it).
2. `npm run db:deploy` then `npm run db:seed`.

The first migration enables the `btree_gist` extension (supported on Neon) for the staff-overlap exclusion constraint.

## Money rules
* Every monetary column is an **`Int` of kobo** (`priceKobo`, `quotedAmountKobo`, `amountPaidKobo`, …). `1 NGN = 100 kobo`.
* No floats: percentages are **basis points** (30% = `3000`) and use integer arithmetic (`common/utils/money.ts`).
* `Int` holds up to ₦21,474,836.47 per value. If a single amount could exceed that, change the column to `BigInt` (and serialise as string).
* `CHECK` constraints reject negative amounts and non-positive payments/refunds.

## Models
`User, Role, RefreshToken, PasswordResetToken, Customer, StaffProfile, ServiceCategory, Service, Product, ProductImage, Booking, BookingItem, BookingAssignment, BookingStatusHistory, BookingNote, AvailabilityRule, BlockedDate, Payment, Refund, WebhookEvent, Notification, Enquiry, BusinessSettings, AuditLog` — UUID keys, `createdAt/updatedAt`, enums for every status, indexes on all lookup/filter columns, uniques on slugs, references, Paystack transaction ids and webhook event keys.

Database-level safeguards (in the init migration): no overlapping un-released assignments per staff member (`EXCLUDE USING gist`), non-negative money, `scheduledEnd > scheduledStart`, `capacity ≥ 1`.

## Migrations
* Develop: edit `prisma/schema.prisma`, run `npm run db:migrate -- --name what_changed`.
* Deploy: `npm run db:deploy`.
* The `20261213100000_init` migration follows Prisma's DDL conventions plus the hand-written safeguards at its end. **Note:** it was produced where Prisma's schema engine could not be downloaded, so after your first `npm run db:migrate` against an empty dev database, confirm Prisma reports no drift (it will only flag the custom constraints it doesn't model, which is expected).

## Resetting a dev database
`npx prisma migrate reset` (drops, re-applies migrations, re-seeds).
