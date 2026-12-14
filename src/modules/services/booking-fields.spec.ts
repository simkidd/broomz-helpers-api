import { BadRequestException } from '@nestjs/common';
import { ServiceKind } from '../../generated/prisma/client.js';
import { BOOKING_FIELD_PRESETS, assertValidFieldDefinitions, validateBookingDetails } from './booking-fields.js';

describe('booking field presets', () => {
  it('cover every service kind and are valid definitions', () => {
    for (const kind of Object.values(ServiceKind)) {
      expect(BOOKING_FIELD_PRESETS[kind]).toBeDefined();
      expect(() => assertValidFieldDefinitions(BOOKING_FIELD_PRESETS[kind])).not.toThrow();
    }
  });
  it('capture the requirements in the brief', () => {
    const keys = (k: ServiceKind) => BOOKING_FIELD_PRESETS[k].map((f) => f.key);
    expect(keys('JANITORIAL')).toEqual(expect.arrayContaining(['propertyType', 'serviceFrequency']));
    expect(keys('FUMIGATION')).toEqual(expect.arrayContaining(['propertyType', 'propertySize', 'pestProblem']));
    expect(keys('MOVING')).toEqual(expect.arrayContaining(['pickupAddress', 'destinationAddress', 'inventoryDescription']));
    expect(keys('LOGISTICS')).toEqual(expect.arrayContaining(['pickupAddress', 'destinationAddress', 'parcelDescription', 'deliveryRequirements']));
    expect(keys('DESIGN')).toEqual(expect.arrayContaining(['consultationType', 'projectDescription']));
    expect(keys('ERRAND')).toEqual(expect.arrayContaining(['taskDescription', 'preferredCompletionTime']));
    expect(keys('WASTE_MANAGEMENT')).toEqual(expect.arrayContaining(['wasteType', 'estimatedVolume', 'collectionSchedule']));
  });
});

describe('validateBookingDetails', () => {
  const fields = BOOKING_FIELD_PRESETS.FUMIGATION;
  it('accepts valid answers, sanitises text and drops unknown keys', () => {
    const out = validateBookingDetails(fields, { propertyType: 'Office', propertySize: ' 4 bed <b>duplex</b> ', pestProblem: ['Rodents', 'Rodents'], evil: 'x' });
    expect(out).toEqual({ propertyType: 'Office', propertySize: '4 bed duplex', pestProblem: ['Rodents'] });
  });
  it('reports all missing/invalid fields together', () => {
    try {
      validateBookingDetails(fields, { propertyType: 'Castle' });
      throw new Error('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(BadRequestException);
      const body = (e as BadRequestException).getResponse() as { details: { fields: Record<string, string> } };
      expect(Object.keys(body.details.fields).sort()).toEqual(['pestProblem', 'propertySize', 'propertyType']);
    }
  });
  it('rejects malformed admin field definitions', () => {
    expect(() => assertValidFieldDefinitions([{ key: 'a', label: 'A', type: 'select', required: true }])).toThrow();
    expect(() => assertValidFieldDefinitions([{ key: 'a b', label: 'A', type: 'text', required: false }])).toThrow();
    expect(() => assertValidFieldDefinitions([{ key: 'a', label: 'A', type: 'text', required: false }, { key: 'a', label: 'B', type: 'text', required: false }])).toThrow();
  });
});
