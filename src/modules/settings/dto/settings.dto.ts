import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  IsPhone,
  NormalizeEmail,
  Sanitize,
} from '../../../common/decorators/index.js';

export class UpdateSettingsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  @Sanitize(120)
  businessName?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  @Sanitize(120)
  brandName?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Sanitize(200)
  tagline?: string;
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(6)
  @IsPhone({ each: true })
  phones?: string[];
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  @Sanitize(60)
  instagramHandle?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  @Sanitize(60)
  tiktokHandle?: string | null;
  @ApiPropertyOptional({
    description:
      'Leave null until the business confirms an address — never invented',
  })
  @IsOptional()
  @IsEmail()
  @NormalizeEmail()
  contactEmail?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  @Sanitize(300)
  address?: string | null;
  @ApiPropertyOptional({
    description: 'Set ONLY once the number is confirmed WhatsApp-enabled',
  })
  @IsOptional()
  @IsPhone()
  whatsappNumber?: string | null;
  @ApiPropertyOptional({ example: 'Africa/Lagos' })
  @IsOptional()
  @Matches(/^[A-Za-z_]+\/[A-Za-z_\-/]+$|^UTC$/)
  timezone?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(15)
  @Max(1440)
  defaultSlotMinutes?: number;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(480)
  defaultBufferMinutes?: number;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(720)
  minNoticeHours?: number;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(730)
  maxAdvanceDays?: number;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Sanitize(80)
  bankName?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  @Sanitize(120)
  bankAccountName?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(30)
  @Sanitize(30)
  bankAccountNumber?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(168)
  reminderHoursBefore?: number;
}
