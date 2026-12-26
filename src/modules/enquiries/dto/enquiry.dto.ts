import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import { EnquiryStatus } from '../../../generated/prisma/client.js';
import {
  IsPhone,
  NormalizeEmail,
  Sanitize,
} from '../../../common/decorators/index.js';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';

export class CreateEnquiryDto {
  @ApiProperty()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  @Sanitize(120)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  @NormalizeEmail()
  email?: string;

  @ApiProperty({ example: '09073158159' })
  @IsPhone()
  phone!: string;

  @ApiPropertyOptional({ description: 'Service category the enquiry is about' })
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(150)
  @Sanitize(150)
  subject?: string;

  @ApiProperty()
  @IsString()
  @MinLength(5)
  @MaxLength(4000)
  @Sanitize(4000)
  message!: string;
}

export class UpdateEnquiryDto {
  @ApiPropertyOptional({ enum: EnquiryStatus })
  @IsOptional()
  @IsEnum(EnquiryStatus)
  status?: EnquiryStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  assignedToId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  @Sanitize(4000)
  adminNotes?: string;
}

export class EnquiryQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: EnquiryStatus })
  @IsOptional()
  @IsEnum(EnquiryStatus)
  status?: EnquiryStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string;
}
