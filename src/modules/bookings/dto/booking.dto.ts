import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsEnum,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { BookingStatus } from '../../../generated/prisma/client.js';
import {
  IsPhone,
  NormalizeEmail,
  Sanitize,
} from '../../../common/decorators/index.js';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';

export class BookingItemInputDto {
  @ApiProperty() @IsUUID() productId!: string;
  @ApiProperty({ minimum: 1 }) @IsInt() @Min(1) @Max(1000) quantity!: number;
}

export class CreateBookingDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() serviceId?: string;
  @ApiPropertyOptional({ description: 'Alternative to serviceId' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  serviceSlug?: string;
  @ApiPropertyOptional({
    example: '2026-12-21T08:00:00.000Z',
    description:
      'Start of a slot returned by GET /availability/slots. Required for scheduled services.',
  })
  @IsOptional()
  @IsDateString()
  scheduledStart?: string;

  @ApiProperty()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  @Sanitize(120)
  contactName!: string;
  @ApiPropertyOptional({ description: 'Required later to pay online' })
  @IsOptional()
  @IsEmail()
  @NormalizeEmail()
  contactEmail?: string;
  @ApiProperty({ example: '09073158159' }) @IsPhone() contactPhone!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  @Sanitize(300)
  addressLine?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Sanitize(100)
  city?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Sanitize(100)
  state?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Sanitize(500)
  locationNotes?: string;

  @ApiPropertyOptional({
    description:
      'Answers to the service’s bookingFields (see GET /services/:slug)',
    type: 'object',
    additionalProperties: true,
  })
  @IsOptional()
  @IsObject()
  details?: Record<string, unknown>;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  @Sanitize(2000)
  customerNotes?: string;

  @ApiPropertyOptional({
    type: [BookingItemInputDto],
    description: 'Cleaning-product order lines',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => BookingItemInputDto)
  items?: BookingItemInputDto[];
}

export class LookupDto {
  @ApiProperty({ example: 'BH-261213-AB12C' })
  @IsString()
  @MaxLength(40)
  reference!: string;
  @ApiProperty({ description: 'The phone number or email used on the booking' })
  @IsString()
  @MinLength(5)
  @MaxLength(120)
  contact!: string;
}

export class CustomerCancelDto extends LookupDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Sanitize(500)
  reason?: string;
}

export class CustomerRescheduleDto extends LookupDto {
  @ApiProperty() @IsDateString() scheduledStart!: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Sanitize(500)
  reason?: string;
}

export class ClaimBookingDto extends LookupDto {}

export class BookingQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    enum: BookingStatus,
    isArray: true,
    description: 'Repeat or comma-separate for several',
  })
  @IsOptional()
  @Type(() => String)
  status?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() serviceId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() customerId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() staffProfileId?: string;
  @ApiPropertyOptional({
    description: 'Scheduled on/after (YYYY-MM-DD, business timezone)',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;
  @ApiPropertyOptional({
    description: 'Scheduled before end of this day (YYYY-MM-DD)',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;
}

export class SetStatusDto {
  @ApiProperty({
    enum: [
      BookingStatus.UNDER_REVIEW,
      BookingStatus.AWAITING_QUOTE,
      BookingStatus.IN_PROGRESS,
      BookingStatus.COMPLETED,
    ],
  })
  @IsEnum(BookingStatus)
  status!: BookingStatus;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Sanitize(500)
  note?: string;
}

export class ApproveBookingDto {
  @ApiPropertyOptional({
    description:
      'Quoted total in kobo. Required for quotation/consultation/starting-price services unless paymentRequired is false.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  quotedAmountKobo?: number;
  @ApiPropertyOptional({
    description:
      'Deposit due up-front in kobo. Omit to use the service’s deposit rule, else the full amount is due.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  depositRequiredKobo?: number;
  @ApiPropertyOptional({
    description:
      'Set false to confirm without collecting online payment (e.g. free consultation or offline payment).',
  })
  @IsOptional()
  @IsBoolean()
  paymentRequired?: boolean;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Sanitize(500)
  note?: string;
}

export class RejectBookingDto {
  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  @Sanitize(500)
  reason!: string;
}

export class CancelBookingDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Sanitize(500)
  reason?: string;
}

export class RescheduleBookingDto {
  @ApiProperty() @IsDateString() scheduledStart!: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Sanitize(500)
  reason?: string;
}

export class AssignStaffDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @IsUUID(undefined, { each: true })
  staffProfileIds!: string[];
}

export class AddNoteDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  @Sanitize(2000)
  body!: string;
}
