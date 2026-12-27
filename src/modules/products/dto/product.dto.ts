import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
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
  ValidateNested,
} from 'class-validator';
import { Sanitize } from '../../../common/decorators/index.js';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';

export class ProductVariantInputDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() id?: string;

  @ApiProperty({ example: '4L' })
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  @Sanitize(60)
  label!: string;

  @ApiPropertyOptional({ description: 'kobo; leave empty for price on request' })
  @IsOptional()
  @IsInt()
  @Min(1)
  priceKobo?: number | null;

  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) stockQuantity?: number;
}

export class CreateProductDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() categoryId?: string;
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
  @MaxLength(60)
  @Sanitize(60)
  sku?: string;
  @ApiProperty()
  @IsString()
  @MinLength(5)
  @MaxLength(5000)
  @Sanitize(5000)
  description!: string;
  @ApiPropertyOptional({ example: 'litre' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  @Sanitize(30)
  unit?: string;
  @ApiPropertyOptional({
    description: 'kobo. Leave empty if the product is quote-on-request.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  priceKobo?: number | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  minOrderQuantity?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) stockQuantity?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() madeToOrder?: boolean;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(60)
  prepDays?: number;
  @ApiPropertyOptional({ type: [ProductVariantInputDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ProductVariantInputDto)
  variants?: ProductVariantInputDto[];
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) sortOrder?: number;
}
export class UpdateProductDto extends PartialType(CreateProductDto) {}

export class AddProductImageDto {
  @ApiProperty() @IsUrl({ require_tld: false }) url!: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Sanitize(200)
  altText?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) sortOrder?: number;
}

export class ProductQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Category slug' })
  @IsOptional()
  @IsString()
  category?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() isActive?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() inStock?: string;
}
