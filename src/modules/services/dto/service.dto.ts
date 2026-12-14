import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  DepositType,
  PricingModel,
  ServiceKind,
} from '../../../generated/prisma/client.js';
import { Sanitize } from '../../../common/decorators/index.js';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';

export class CreateServiceDto {
  @ApiProperty() @IsUUID() categoryId!: string;
  @ApiProperty()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  @Sanitize(120)
  name!: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  @MaxLength(100)
  slug?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  @Sanitize(300)
  summary?: string;
  @ApiProperty()
  @IsString()
  @MinLength(10)
  @MaxLength(8000)
  @Sanitize(8000)
  description!: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsUrl({ require_tld: false })
  imageUrl?: string;
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  benefits?: string[];
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) sortOrder?: number;

  @ApiPropertyOptional({
    enum: ServiceKind,
    description: 'Chooses the default booking-requirement fields',
  })
  @IsOptional()
  @IsEnum(ServiceKind)
  kind?: ServiceKind;
  @ApiPropertyOptional({ enum: PricingModel })
  @IsOptional()
  @IsEnum(PricingModel)
  pricingModel?: PricingModel;
  @ApiPropertyOptional({
    description: 'kobo (₦1 = 100 kobo). Required for FIXED pricing.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  basePriceKobo?: number | null;
  @ApiPropertyOptional({ enum: DepositType })
  @IsOptional()
  @IsEnum(DepositType)
  depositType?: DepositType;
  @ApiPropertyOptional({
    description:
      'kobo for FIXED_AMOUNT; basis points (1% = 100) for PERCENTAGE',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  depositValue?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  requiresScheduling?: boolean;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(15)
  @Max(1440)
  estimatedDurationMinutes?: number | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(15)
  @Max(1440)
  slotDurationMinutes?: number | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(480)
  bufferMinutes?: number | null;
  @ApiPropertyOptional({
    description:
      'How many bookings may share the same slot (e.g. number of crews)',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  capacity?: number;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(720)
  minNoticeHours?: number | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(730)
  maxAdvanceDays?: number | null;

  @ApiPropertyOptional({
    description:
      'Booking requirement field definitions (see GET /services/:slug). Defaults to the preset for `kind`.',
  })
  @IsOptional()
  @IsArray()
  bookingFields?: unknown[];
}

export class UpdateServiceDto extends PartialType(CreateServiceDto) {}

export class ServiceQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Category slug' })
  @IsOptional()
  @IsString()
  category?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() categoryId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() isActive?: string;
  @ApiPropertyOptional({ enum: PricingModel })
  @IsOptional()
  @IsEnum(PricingModel)
  pricingModel?: PricingModel;
}
