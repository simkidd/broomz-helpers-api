import { BadRequestException } from '@nestjs/common';
import { ServiceKind } from '../../generated/prisma/client.js';
import { sanitizeText } from '../../common/utils/text.js';
import {
  DATE_RE,
  TIME_RE,
  isValidDateString,
} from '../../common/utils/time.js';

export type FieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'select'
  | 'multiselect'
  | 'date'
  | 'time'
  | 'boolean'
  | 'phone';

export interface BookingField {
  key: string;
  label: string;
  type: FieldType;
  required: boolean;
  options?: string[];
  min?: number;
  max?: number;
  placeholder?: string;
  helpText?: string;
}

const f = (
  key: string,
  label: string,
  type: FieldType,
  required = false,
  extra: Partial<BookingField> = {},
): BookingField => ({ key, label, type, required, ...extra });

const PROPERTY_TYPES = [
  'Home / Apartment',
  'Office',
  'Shop / Retail',
  'Commercial building',
  'Institution / School',
  'Other',
];

/**
 * Starting point for each kind of service. Administrators can edit these per service
 * (PATCH /admin/services/:id → bookingFields) — they are form definitions, not business claims.
 */
export const BOOKING_FIELD_PRESETS: Record<ServiceKind, BookingField[]> = {
  JANITORIAL: [
    f('propertyType', 'Property type', 'select', true, {
      options: PROPERTY_TYPES,
    }),
    f('serviceFrequency', 'Service frequency', 'select', true, {
      options: ['One-time', 'Daily', 'Weekly', 'Fortnightly', 'Monthly'],
    }),
    f('propertySize', 'Approximate property size', 'text', false, {
      placeholder: 'e.g. 3-bedroom flat, 200 sqm office',
    }),
    f(
      'preferredSchedule',
      'Preferred schedule / access times',
      'textarea',
      false,
    ),
  ],
  WASTE_MANAGEMENT: [
    f('wasteType', 'Type of waste', 'select', true, {
      options: [
        'Household',
        'Commercial',
        'Construction / debris',
        'Garden / organic',
        'Other',
      ],
    }),
    f('estimatedVolume', 'Estimated volume', 'text', true, {
      placeholder: 'e.g. 10 bags, 2 bins, 1 truckload',
    }),
    f('collectionSchedule', 'Collection schedule', 'select', true, {
      options: ['One-off pickup', 'Daily', 'Weekly', 'Fortnightly', 'Monthly'],
    }),
  ],
  FUMIGATION: [
    f('propertyType', 'Property type', 'select', true, {
      options: PROPERTY_TYPES,
    }),
    f('propertySize', 'Property size', 'text', true, {
      placeholder: 'e.g. 4-bedroom duplex, 150 sqm',
    }),
    f('pestProblem', 'Pest problem', 'multiselect', true, {
      options: [
        'Cockroaches',
        'Rodents',
        'Termites',
        'Bedbugs',
        'Mosquitoes',
        'Ants',
        'Other',
      ],
    }),
    f('pestDetails', 'Describe the problem', 'textarea', false),
  ],
  PRODUCT_ORDER: [
    f('deliveryPreference', 'Delivery or pick-up preference', 'text', false),
  ],
  DESIGN: [
    f('designType', 'Type of project', 'select', true, {
      options: [
        'Interior design',
        'Exterior design',
        'Both interior and exterior',
      ],
    }),
    f('consultationType', 'Consultation preference', 'select', true, {
      options: ['On-site consultation', 'Phone / video consultation'],
    }),
    f('projectDescription', 'Project description', 'textarea', true),
  ],
  MOVING: [
    f('pickupAddress', 'Pickup address', 'text', true),
    f('destinationAddress', 'Destination address', 'text', true),
    f('inventoryDescription', 'Inventory description', 'textarea', true, {
      placeholder: 'List major items and approximate quantities',
    }),
    f(
      'accessNotes',
      'Access notes (floors, lifts, parking)',
      'textarea',
      false,
    ),
  ],
  ERRAND: [
    f('taskDescription', 'Task description', 'textarea', true),
    f('preferredCompletionTime', 'Preferred completion time', 'text', false, {
      placeholder: 'e.g. before 4pm',
    }),
  ],
  LOGISTICS: [
    f('pickupAddress', 'Pickup address', 'text', true),
    f('destinationAddress', 'Delivery address', 'text', true),
    f('parcelDescription', 'Parcel details', 'textarea', true),
    f('parcelCount', 'Number of parcels', 'number', false, {
      min: 1,
      max: 1000,
    }),
    f('recipientName', 'Recipient name', 'text', true),
    f('recipientPhone', 'Recipient phone', 'phone', true),
    f('deliveryRequirements', 'Delivery requirements', 'textarea', false),
  ],
  GENERAL: [],
};

/** Moving and logistics carry their addresses in `details`; everything else needs the booking location. */
export const LOCATION_OPTIONAL_KINDS: ServiceKind[] = [
  ServiceKind.MOVING,
  ServiceKind.LOGISTICS,
];

const KEY_RE = /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/;

/** Validates a field-definition array supplied by an administrator. */
export function assertValidFieldDefinitions(
  fields: unknown,
): asserts fields is BookingField[] {
  if (!Array.isArray(fields))
    throw new BadRequestException('bookingFields must be an array');
  if (fields.length > 40)
    throw new BadRequestException(
      'A service can have at most 40 booking fields',
    );
  const seen = new Set<string>();
  const types: FieldType[] = [
    'text',
    'textarea',
    'number',
    'select',
    'multiselect',
    'date',
    'time',
    'boolean',
    'phone',
  ];
  for (const fld of fields as BookingField[]) {
    if (!fld || typeof fld !== 'object')
      throw new BadRequestException('Invalid booking field definition');
    if (!KEY_RE.test(fld.key))
      throw new BadRequestException(
        `Invalid field key "${fld.key}" (letters, digits, underscore; must start with a letter)`,
      );
    if (seen.has(fld.key))
      throw new BadRequestException(`Duplicate field key "${fld.key}"`);
    seen.add(fld.key);
    if (!types.includes(fld.type))
      throw new BadRequestException(
        `Field "${fld.key}" has unsupported type "${fld.type}"`,
      );
    if (typeof fld.label !== 'string' || !fld.label.trim())
      throw new BadRequestException(`Field "${fld.key}" needs a label`);
    if (
      (fld.type === 'select' || fld.type === 'multiselect') &&
      (!Array.isArray(fld.options) || fld.options.length === 0)
    ) {
      throw new BadRequestException(
        `Field "${fld.key}" needs at least one option`,
      );
    }
  }
}

/**
 * Validates and cleans the customer's service-specific answers against the service's field definitions.
 * Unknown keys are dropped; strings are sanitised; all problems are reported together.
 */
export function validateBookingDetails(
  fields: BookingField[],
  raw: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const input = raw ?? {};
  const out: Record<string, unknown> = {};
  const problems: Record<string, string> = {};

  for (const fld of fields) {
    const v = input[fld.key];
    const empty =
      v === undefined ||
      v === null ||
      v === '' ||
      (Array.isArray(v) && v.length === 0);
    if (empty) {
      if (fld.required && fld.type !== 'boolean')
        problems[fld.key] = `${fld.label} is required`;
      continue;
    }
    switch (fld.type) {
      case 'text':
      case 'textarea':
      case 'phone': {
        if (typeof v !== 'string') {
          problems[fld.key] = `${fld.label} must be text`;
          break;
        }
        out[fld.key] = sanitizeText(v, fld.type === 'textarea' ? 4000 : 500);
        break;
      }
      case 'number': {
        const n = typeof v === 'number' ? v : Number(v);
        if (!Number.isFinite(n)) {
          problems[fld.key] = `${fld.label} must be a number`;
          break;
        }
        if (fld.min !== undefined && n < fld.min) {
          problems[fld.key] = `${fld.label} must be at least ${fld.min}`;
          break;
        }
        if (fld.max !== undefined && n > fld.max) {
          problems[fld.key] = `${fld.label} must be at most ${fld.max}`;
          break;
        }
        out[fld.key] = n;
        break;
      }
      case 'select': {
        if (typeof v !== 'string' || !fld.options?.includes(v))
          problems[fld.key] =
            `${fld.label} must be one of: ${fld.options?.join(', ')}`;
        else out[fld.key] = v;
        break;
      }
      case 'multiselect': {
        if (
          !Array.isArray(v) ||
          v.some((x) => typeof x !== 'string' || !fld.options?.includes(x))
        )
          problems[fld.key] = `${fld.label} contains an invalid choice`;
        else out[fld.key] = [...new Set(v as string[])];
        break;
      }
      case 'date': {
        if (typeof v !== 'string' || !DATE_RE.test(v) || !isValidDateString(v))
          problems[fld.key] = `${fld.label} must be a date (YYYY-MM-DD)`;
        else out[fld.key] = v;
        break;
      }
      case 'time': {
        if (typeof v !== 'string' || !TIME_RE.test(v))
          problems[fld.key] = `${fld.label} must be a time (HH:mm)`;
        else out[fld.key] = v;
        break;
      }
      case 'boolean': {
        out[fld.key] = v === true || v === 'true';
        break;
      }
    }
  }
  if (Object.keys(problems).length) {
    throw new BadRequestException({
      message: 'Some booking details are missing or invalid',
      error: 'Bad Request',
      details: { fields: problems },
    });
  }
  return out;
}
