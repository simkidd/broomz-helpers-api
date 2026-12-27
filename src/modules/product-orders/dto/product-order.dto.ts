import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { ProductOrderStatus } from '../../../generated/prisma/client.js';
import {
  IsPhone,
  NormalizeEmail,
  Sanitize,
} from '../../../common/decorators/index.js';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { SHIPPING_OPTION_IDS } from '../shipping.js';

export class ProductOrderItemInputDto {
  @ApiProperty() @IsUUID() productId!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() variantId?: string;
  @ApiProperty({ minimum: 1, maximum: 1000 })
  @IsInt()
  @Min(1)
  @Max(1000)
  quantity!: number;
}

export class CreateProductOrderDto {
  @ApiProperty()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  @Sanitize(120)
  contactName!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  @NormalizeEmail()
  contactEmail?: string;

  @ApiProperty({ example: '09073158159' })
  @IsPhone()
  contactPhone!: string;

  @ApiProperty()
  @IsString()
  @MinLength(5)
  @MaxLength(300)
  @Sanitize(300)
  deliveryAddress!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Sanitize(100)
  deliveryCity?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Sanitize(100)
  deliveryState?: string;

  @ApiPropertyOptional({ example: '2026-12-28' })
  @IsOptional()
  @IsDateString()
  deliveryDate?: string;

  @ApiPropertyOptional({ enum: SHIPPING_OPTION_IDS })
  @IsOptional()
  @IsIn(SHIPPING_OPTION_IDS)
  shippingOption?: string;

  @ApiPropertyOptional({ enum: ['PAYSTACK', 'BANK_TRANSFER'] })
  @IsOptional()
  @IsIn(['PAYSTACK', 'BANK_TRANSFER'])
  paymentMethod?: 'PAYSTACK' | 'BANK_TRANSFER';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Sanitize(500)
  deliveryNotes?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  @Sanitize(2000)
  customerNotes?: string;

  @ApiProperty({ type: [ProductOrderItemInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ProductOrderItemInputDto)
  items!: ProductOrderItemInputDto[];
}

export class LookupProductOrderDto {
  @ApiProperty({ example: 'BHO-261218-AB12C' })
  @IsString()
  @MinLength(8)
  @MaxLength(40)
  reference!: string;

  @ApiProperty({ description: 'The phone number or email used on the request' })
  @IsString()
  @MinLength(5)
  @MaxLength(120)
  contact!: string;
}

export class ConfirmBankTransferDto extends LookupProductOrderDto {}

export class ProductOrderQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: ProductOrderStatus })
  @IsOptional()
  @IsEnum(ProductOrderStatus)
  status?: ProductOrderStatus;
}

export class UpdateProductOrderDto {
  @ApiPropertyOptional({ enum: ProductOrderStatus })
  @IsOptional()
  @IsEnum(ProductOrderStatus)
  status?: ProductOrderStatus;

  @ApiPropertyOptional({ description: 'Final quoted total in kobo' })
  @IsOptional()
  @IsInt()
  @Min(1)
  quotedAmountKobo?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  @Sanitize(2000)
  adminNotes?: string | null;
}
