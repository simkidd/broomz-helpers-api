import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PaymentStatus, PaymentType } from '../../../generated/prisma/client.js';
import { NormalizeEmail, Sanitize } from '../../../common/decorators/index.js';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';

export class InitializePaymentDto {
  @ApiProperty({ example: 'BH-261213-AB12C' })
  @IsString()
  @MaxLength(40)
  bookingReference!: string;
  @ApiPropertyOptional({
    description:
      'Phone/email used on the booking. Not needed when signed in as the booking’s customer.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  contact?: string;
  @ApiProperty({
    enum: PaymentType,
    description:
      'DEPOSIT, FULL or BALANCE — the amount is always computed by the server',
  })
  @IsEnum(PaymentType)
  type!: PaymentType;
  @ApiPropertyOptional({
    description: 'Needed only if the booking has no email on file',
  })
  @IsOptional()
  @IsEmail()
  @NormalizeEmail()
  email?: string;
}

export class PaymentQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: PaymentStatus })
  @IsOptional()
  @IsEnum(PaymentStatus)
  status?: PaymentStatus;
  @ApiPropertyOptional({ enum: PaymentType })
  @IsOptional()
  @IsEnum(PaymentType)
  type?: PaymentType;
  @ApiPropertyOptional() @IsOptional() @IsUUID() bookingId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() productOrderId?: string;
}

export class CreateRefundDto {
  @ApiPropertyOptional({
    description: 'kobo; defaults to the full refundable amount',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  amountKobo?: number;
  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  @Sanitize(300)
  reason!: string;
}
