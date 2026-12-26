import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Sanitize } from '../../../common/decorators/index.js';

export class CreateTestimonialDto {
  @ApiProperty()
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  @Sanitize(80)
  customerName!: string;

  @ApiPropertyOptional({ example: 'Shelter Afrique, Uyo' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Sanitize(80)
  roleOrLocation?: string | null;

  @ApiPropertyOptional({ example: 'Deep Cleaning' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Sanitize(80)
  serviceName?: string | null;

  @ApiPropertyOptional({ minimum: 1, maximum: 5, default: 5 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  rating?: number;

  @ApiProperty()
  @IsString()
  @MinLength(10)
  @MaxLength(600)
  @Sanitize(600)
  quote!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPublished?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

export class UpdateTestimonialDto extends PartialType(CreateTestimonialDto) {}
