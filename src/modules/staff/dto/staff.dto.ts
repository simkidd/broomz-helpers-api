import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  IsPhone,
  NormalizeEmail,
  Sanitize,
} from '../../../common/decorators/index.js';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { PASSWORD_MESSAGE, PASSWORD_RULE } from '../../auth/dto/auth.dto.js';

export class CreateStaffDto {
  @ApiProperty() @IsEmail() @NormalizeEmail() email!: string;

  @ApiProperty()
  @IsString()
  @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE })
  password!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  @Sanitize(60)
  firstName!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  @Sanitize(60)
  lastName!: string;

  @ApiPropertyOptional() @IsOptional() @IsPhone() phone?: string;

  @ApiPropertyOptional({
    enum: ['STAFF', 'OPERATIONS_MANAGER'],
    default: 'STAFF',
  })
  @IsOptional()
  @IsIn(['STAFF', 'OPERATIONS_MANAGER'])
  role?: 'STAFF' | 'OPERATIONS_MANAGER';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Sanitize(80)
  jobTitle?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(30)
  @Sanitize(30)
  employeeCode?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  skills?: string[];

  @ApiPropertyOptional() @IsOptional() @IsBoolean() isBookable?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  @Sanitize(2000)
  notes?: string;
}

export class UpdateStaffDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  @Sanitize(60)
  firstName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  @Sanitize(60)
  lastName?: string;

  @ApiPropertyOptional() @IsOptional() @IsPhone() phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Sanitize(80)
  jobTitle?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(30)
  @Sanitize(30)
  employeeCode?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  skills?: string[];

  @ApiPropertyOptional() @IsOptional() @IsBoolean() isBookable?: boolean;

  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  @Sanitize(2000)
  notes?: string;
}

export class StaffQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() isBookable?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() isActive?: string;
}
