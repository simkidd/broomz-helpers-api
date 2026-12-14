/**
 * Seed: roles, the eight service categories + one starter service each, business settings,
 * default weekly hours and the first Super Admin.
 *
 * Deliberately NOT seeded: prices, customers, bookings, email/address/CAC details.
 * Everything seeded here is editable through the admin API. Safe to re-run (idempotent).
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  PrismaClient,
  RoleName,
  ServiceKind,
  PricingModel,
  AvailabilityScope,
} from '../src/generated/prisma/client.js';
import { BOOKING_FIELD_PRESETS } from '../src/modules/services/booking-fields.js';
import { hashPassword } from '../src/common/utils/crypto.js';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

const ROLES: [RoleName, string][] = [
  [RoleName.SUPER_ADMIN, 'Full access, including users, settings and refunds'],
  [RoleName.ADMIN, 'Manage catalogue, staff, settings and bookings'],
  [
    RoleName.OPERATIONS_MANAGER,
    'Run bookings, scheduling, customers, enquiries and payments (read)',
  ],
  [RoleName.STAFF, 'Field staff — see and progress assigned bookings'],
  [RoleName.CUSTOMER, 'Registered customer account (internal)'],
];

// Names are the business's own. Descriptions are neutral placeholder copy for admins to refine.
const CATALOGUE: {
  name: string;
  slug: string;
  kind: ServiceKind;
  description: string;
  scheduling?: boolean;
}[] = [
  {
    name: 'Janitorial Services',
    slug: 'janitorial-services',
    kind: ServiceKind.JANITORIAL,
    description:
      'Cleaning and janitorial services for homes, offices and commercial properties, on a one-time or recurring basis.',
  },
  {
    name: 'Waste Management',
    slug: 'waste-management',
    kind: ServiceKind.WASTE_MANAGEMENT,
    description:
      'Waste collection and disposal for households and businesses, as a one-off pickup or on a regular schedule.',
  },
  {
    name: 'Fumigation',
    slug: 'fumigation',
    kind: ServiceKind.FUMIGATION,
    description:
      'Pest control and fumigation for homes, offices and commercial spaces.',
  },
  {
    name: 'Cleaning Product',
    slug: 'cleaning-product',
    kind: ServiceKind.PRODUCT_ORDER,
    description:
      'Cleaning products available to order. Choose your products and submit an order request.',
    scheduling: false,
  },
  {
    name: 'Interior & Exterior Design',
    slug: 'interior-and-exterior-design',
    kind: ServiceKind.DESIGN,
    description:
      'Interior and exterior design consultation and project support.',
  },
  {
    name: 'Moving Services',
    slug: 'moving-services',
    kind: ServiceKind.MOVING,
    description: 'Moving and relocation assistance for homes and offices.',
  },
  {
    name: 'Errand Running',
    slug: 'errand-running',
    kind: ServiceKind.ERRAND,
    description:
      'Everyday errands handled on your behalf — tell us the task and when you need it done.',
  },
  {
    name: 'Logistics',
    slug: 'logistics',
    kind: ServiceKind.LOGISTICS,
    description: 'Parcel pick-up and delivery.',
  },
];

async function main() {
  for (const [name, description] of ROLES) {
    await prisma.role.upsert({
      where: { name },
      update: { description },
      create: { name, description },
    });
  }

  await prisma.businessSettings.upsert({
    where: { key: 'default' },
    update: {},
    create: {
      key: 'default',
      businessName: 'Broomz Empire Limited',
      brandName: 'Broomz Helpers',
      tagline: 'Protecting Spaces. Protecting Lives.',
      phones: ['+2349073158159', '+2349032751456'],
      instagramHandle: '@broomsempirelimited',
      tiktokHandle: '@precious_helpers',
      // contactEmail, address and whatsappNumber intentionally left empty — never invented.
    },
  });

  // Placeholder weekly hours so slots exist out of the box. Review under Admin → Settings → Availability.
  const businessRules = await prisma.availabilityRule.count({
    where: { scope: AvailabilityScope.BUSINESS },
  });
  if (businessRules === 0) {
    await prisma.availabilityRule.createMany({
      data: [1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
        scope: AvailabilityScope.BUSINESS,
        dayOfWeek,
        startTime: '08:00',
        endTime: '17:00',
      })),
    });
  }

  for (const [i, c] of CATALOGUE.entries()) {
    const category = await prisma.serviceCategory.upsert({
      where: { slug: c.slug },
      update: { name: c.name, sortOrder: i },
      create: {
        name: c.name,
        slug: c.slug,
        sortOrder: i,
        description: c.description,
      },
    });
    await prisma.service.upsert({
      where: { slug: c.slug },
      update: {}, // never overwrite what admins have edited
      create: {
        categoryId: category.id,
        name: c.name,
        slug: c.slug,
        description: c.description,
        sortOrder: i,
        kind: c.kind,
        pricingModel: PricingModel.QUOTATION_REQUIRED, // no prices are invented
        requiresScheduling: c.scheduling ?? true,
        bookingFields: BOOKING_FIELD_PRESETS[c.kind] as object[],
      },
    });
  }

  const email = process.env.SEED_SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_SUPER_ADMIN_PASSWORD;
  if (email && password) {
    if (!/^(?=.*[A-Za-z])(?=.*\d).{8,128}$/.test(password))
      throw new Error(
        'SEED_SUPER_ADMIN_PASSWORD must be 10+ characters with a letter and a number',
      );
    const role = await prisma.role.findUniqueOrThrow({
      where: { name: RoleName.SUPER_ADMIN },
    });
    const existing = await prisma.user.findUnique({ where: { email } });
    if (!existing) {
      await prisma.user.create({
        data: {
          email,
          passwordHash: await hashPassword(password),
          firstName: 'Super',
          lastName: 'Admin',
          roleId: role.id,
        },
      });
      console.log(
        `Created Super Admin ${email} — change this password after first login.`,
      );
    } else console.log(`Super Admin ${email} already exists — left unchanged.`);
  } else {
    console.warn(
      'SEED_SUPER_ADMIN_EMAIL / SEED_SUPER_ADMIN_PASSWORD not set: no admin account created. Set them and re-run `npm run db:seed`.',
    );
  }
  console.log('Seed complete.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
