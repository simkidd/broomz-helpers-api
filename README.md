# Broomz Helpers API

Backend for **Broomz Empire Limited** (brand: **Broomz Helpers** — _Protecting Spaces. Protecting Lives._): public website data, online service booking, scheduling, staff management, Paystack payments, notifications and administration.

**Stack:** NestJS 12 · TypeScript · PostgreSQL (Neon) · Prisma 7 · JWT + RBAC · class-validator · Swagger · Paystack · Resend · WhatsApp Business (optional) · S3-compatible storage.

## Quick start

Requirements: Node ≥ 22, npm, a PostgreSQL database (a free [Neon](https://neon.tech) project works).

```bash
npm install                 # also runs `prisma generate`
cp .env.example .env        # then fill in DATABASE_URL, JWT_ACCESS_SECRET, SEED_SUPER_ADMIN_*
npm run db:deploy           # apply migrations
npm run db:seed             # roles, 8 categories + services, settings, hours, first Super Admin
npm run start:dev           # http://localhost:3000 — Swagger UI at /docs
```

Health check: `GET /api/v1/health` (also reports which integrations are configured — never secrets).

Everything except `DATABASE_URL`, `JWT_ACCESS_SECRET` and `FRONTEND_URL` is optional: without Paystack, payment endpoints answer `503`; without Resend/WhatsApp, notifications are logged as **`SKIPPED`** (never `SENT`); without S3, uploads answer `503`.

## Scripts

| Script                                 | Purpose                                                                     |
| -------------------------------------- | --------------------------------------------------------------------------- |
| `npm run start:dev`                    | Watch mode                                                                  |
| `npm run build` / `npm run start:prod` | Production build / run (`node dist/main.js`)                                |
| `npm test`                             | Unit tests (35)                                                             |
| `npm run test:e2e`                     | End-to-end tests (48) against a real PostgreSQL + fake Paystack — see below |
| `npm run db:migrate`                   | Create a new migration in development (`prisma migrate dev`)                |
| `npm run db:deploy`                    | Apply migrations in staging/production                                      |
| `npm run db:seed`                      | Idempotent seed                                                             |
| `npm run docs:api`                     | Regenerate `docs/API.md` from the OpenAPI document                          |

### Running the e2e tests

They **wipe** the database named by `TEST_DATABASE_URL` (default `postgresql://broomz:broomz@localhost:5432/broomz_test`; the name must contain `test`). They rebuild it from the real migration, run the real seed and boot the real app. Rate limiting is disabled only when `NODE_ENV=test`.

## Documentation

|                                                              |                                                             |
| ------------------------------------------------------------ | ----------------------------------------------------------- |
| [docs/API.md](docs/API.md)                                   | Every endpoint (generated). Interactive: `/docs`            |
| [docs/PAYSTACK.md](docs/PAYSTACK.md)                         | Payment flow, webhook, test/live mode, refunds              |
| [docs/WHATSAPP.md](docs/WHATSAPP.md)                         | WhatsApp provider setup (and what happens without it)       |
| [docs/DATABASE.md](docs/DATABASE.md)                         | Neon setup, schema overview, money rules, migrations        |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)                     | Deploying (Render / Railway / Fly / Docker-less), checklist |
| [docs/FRONTEND-INTEGRATION.md](docs/FRONTEND-INTEGRATION.md) | What the separate Next.js app needs to know                 |

## Architecture

```
src/
  auth/ users/ roles/            login, refresh rotation, password reset, RBAC, user admin
  customers/ staff/              CRM records; staff profiles, working days, schedules
  service-categories/ services/  catalogue, pricing models, deposit rules, booking-requirement fields
  products/                      cleaning products + images
  availability/ scheduling/      slot engine, hours, blocked dates, calendar feed, staff availability
  bookings/                      lifecycle, status machine, assignments, reminders (cron)
  payments/ paystack/            checkout, server-side verification, webhook, refunds
  notifications/ email/ whatsapp/  templates, delivery log, Resend, WhatsApp provider abstraction
  enquiries/ uploads/ dashboard/ settings/ audit-logs/ health/
  common/                        guards, decorators, filter, utils (money, time, crypto, text, pagination)
prisma/                          schema, migrations, seed
test/                            e2e suite + fake Paystack server
```

Controllers are thin; business rules live in services; third-party calls are isolated behind `PaystackService`, `EmailService` and the `WhatsAppProvider` interface.

## Roles & access

| Role                   | Can                                                                                                            |
| ---------------------- | -------------------------------------------------------------------------------------------------------------- |
| **Super Admin**        | Everything, incl. managing Admins, settings, refunds, audit logs                                               |
| **Admin**              | Catalogue, products, staff, settings, users below Admin, refunds, audit logs, all operations                   |
| **Operations Manager** | Bookings (approve/reject/reschedule/assign/cancel), calendar, customers, enquiries, payments (read), dashboard |
| **Staff**              | See **only bookings assigned to them**; start/complete those jobs; own calendar                                |
| _Customer_ (internal)  | Optional account: booking history (`/bookings/my`), claim guest bookings                                       |

Guests book with no account. A booking is retrieved with its **reference + the phone/email used** (same error for "not found" and "wrong contact"). Every non-public route is guarded; an e2e test fails the build if a route is added without a role or if an `admin/*` route is made public.

## Booking lifecycle

```
PENDING ─▶ UNDER_REVIEW ─▶ AWAITING_QUOTE ─▶ AWAITING_PAYMENT ─▶ CONFIRMED ─▶ ASSIGNED ─▶ IN_PROGRESS ─▶ COMPLETED
   └──────────────── REJECTED / CANCELLED (from most states) ───────────────┘
```

1. Customer picks a service, a **slot returned by the server** (`GET /availability/slots`), fills the service-specific fields (`bookingFields` from `GET /services/:slug`) and submits → reference `BH-YYMMDD-XXXXX`.
2. Admin reviews → `POST /admin/bookings/:id/approve` with `quotedAmountKobo` (+ optional `depositRequiredKobo`, or the service's deposit rule). Services that need a quotation **cannot be paid for until an admin sets the amount**. `paymentRequired:false` confirms without online payment.
3. Customer gets a payment request; pays through Paystack; the server verifies and the booking becomes `CONFIRMED`.
4. Admin assigns staff (`ASSIGNED`); staff start/complete (`IN_PROGRESS` → `COMPLETED`).

Illegal transitions are rejected; every change is written to `booking_status_history` and the audit log.

### Service-specific requirements

Each service carries admin-editable field definitions (`bookingFields`) that the server validates. Presets cover janitorial (property type, frequency, schedule), fumigation (property type/size, pest problem), moving (pickup, destination, inventory), logistics (pickup, destination, parcel, delivery requirements), design (consultation, description), errands (task, completion time), waste (type, volume, schedule) and cleaning products (product + quantity lines).

## Scheduling & double-booking prevention

- **Hours:** business weekly rules; a service may override them; staff have their own working days; blocked dates/holidays can be whole-day or partial, at business/service/staff level. All times are interpreted in the business timezone (`Africa/Lagos`) and stored in UTC.
- **Slots** are computed on the server: window → slot grid → minus blocks → minus existing bookings (including the service's buffer) → lead-time and max-advance limits. Service `capacity` allows several crews per slot.
- **Booking creation** runs in one transaction that first takes a Postgres advisory lock for _service + day_, then re-checks the slot against live data. A requested time that is not an offered slot is rejected. Verified by an e2e test firing 8 simultaneous requests at the last slot: exactly one succeeds.
- **Staff conflicts** are checked per staff member under an advisory lock **and** enforced by a database `EXCLUDE USING gist` constraint on `booking_assignments`, so even a bypassed application check cannot double-book a person.
- Rescheduling re-validates the new slot (excluding the booking itself) and releases staff assignments, which must be re-made.

## Security

Helmet · CORS limited to `FRONTEND_URL` · global + per-route rate limits (login 8/min, booking 10/min, …) · `ValidationPipe` with `whitelist` + `forbidNonWhitelisted` (unknown fields rejected) · free text stripped of tags/control characters · scrypt password hashing (salted, constant-time compare, timing-equalised login) · short-lived access JWTs, **refresh-token rotation with reuse detection**, sessions revoked on password change/deactivation, accounts re-checked on every request · Paystack webhook HMAC-SHA512 verification on the raw body · env validated at boot · audit log with secret redaction · no stack traces or SQL in error responses.

## Money

All amounts are **integers in kobo** (₦1 = 100). No floating point is used for money anywhere. Fields end in `Kobo`. Deposit percentages are basis points (30% = `3000`). See [docs/DATABASE.md](docs/DATABASE.md).

## Business data policy

Seeded: the eight categories, one starter service per category (neutral placeholder copy, `QUOTATION_REQUIRED`, **no prices**), business name/brand/tagline, the two phone numbers and the Instagram/TikTok handles you supplied, **placeholder** weekly hours (Mon–Sat 08:00–17:00 — review them), and the first Super Admin from `SEED_SUPER_ADMIN_*`.
**Not invented:** email, physical address, CAC/registration number, WhatsApp number, prices, customers. These stay empty until an admin sets them (`PATCH /admin/settings`).
