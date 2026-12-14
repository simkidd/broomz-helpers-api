import {
  ApiProperty,
  ApiPropertyOptional,
  PartialType,
  OmitType,
} from '@nestjs/swagger';
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { RoleName } from '../../../generated/prisma/client.js';
import {
  IsPhone,
  NormalizeEmail,
  Sanitize,
} from '../../../common/decorators/index.js';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { PASSWORD_MESSAGE, PASSWORD_RULE } from '../../auth/dto/auth.dto.js';

export class CreateUserDto {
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
  @ApiProperty({ enum: RoleName }) @IsEnum(RoleName) role!: RoleName;
}

export class UpdateUserDto extends PartialType(
  OmitType(CreateUserDto, ['password', 'email'] as const),
) {
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}

export class AdminResetPasswordDto {
  @ApiProperty()
  @IsString()
  @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE })
  newPassword!: string;
}

export class UserQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: RoleName })
  @IsOptional()
  @IsEnum(RoleName)
  role?: RoleName;
  @ApiPropertyOptional() @IsOptional() @IsString() isActive?: string;
}
