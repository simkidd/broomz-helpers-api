import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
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
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { AvailabilityScope } from '../../../generated/prisma/client.js';
import { Sanitize } from '../../../common/decorators/index.js';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class SlotsQueryDto {
  @ApiPropertyOptional({ description: 'Service id (or use serviceSlug)' })
  @IsOptional()
  @IsUUID()
  serviceId?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  serviceSlug?: string;
  @ApiProperty({
    example: '2026-12-21',
    description: 'Date in the business timezone',
  })
  @Matches(DATE)
  date!: string;
  @ApiPropertyOptional({
    description:
      'Include unavailable slots with the reason (booked, too_soon, blocked)',
  })
  @IsOptional()
  @IsString()
  includeUnavailable?: string;
}

export class OpenDaysQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() serviceId?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  serviceSlug?: string;
  @ApiProperty({ example: '2026-12', description: 'Month, YYYY-MM' })
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/)
  month!: string;
}

export class RuleDto {
  @ApiProperty({
    minimum: 0,
    maximum: 6,
    description: '0 = Sunday … 6 = Saturday',
  })
  @IsInt()
  @Min(0)
  @Max(6)
  dayOfWeek!: number;
  @ApiProperty({ example: '08:00' }) @Matches(TIME) startTime!: string;
  @ApiProperty({ example: '17:00' }) @Matches(TIME) endTime!: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}

export class ReplaceRulesDto {
  @ApiProperty({
    type: [RuleDto],
    description:
      'Replaces ALL rules for the owner. An empty array removes custom rules (owner inherits).',
  })
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => RuleDto)
  rules!: RuleDto[];
}

export class CreateBlockedDateDto {
  @ApiProperty({ enum: AvailabilityScope })
  @IsEnum(AvailabilityScope)
  scope!: AvailabilityScope;
  @ApiPropertyOptional() @IsOptional() @IsUUID() serviceId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() staffProfileId?: string;
  @ApiProperty({ example: '2026-12-25' }) @Matches(DATE) date!: string;
  @ApiPropertyOptional({
    description: 'Omit both times to block the whole day',
  })
  @IsOptional()
  @Matches(TIME)
  startTime?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(TIME) endTime?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Sanitize(200)
  reason?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isHoliday?: boolean;
}

export class BlockedDatesQueryDto {
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) from?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) to?: string;
  @ApiPropertyOptional({ enum: AvailabilityScope })
  @IsOptional()
  @IsEnum(AvailabilityScope)
  scope?: AvailabilityScope;
  @ApiPropertyOptional() @IsOptional() @IsUUID() serviceId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() staffProfileId?: string;
}
