import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsNotEmpty,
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

export const PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*\d).{8,128}$/;
export const PASSWORD_MESSAGE =
  'Password must be 8 characters and include at least one letter and one number';

export class LoginDto {
  @ApiProperty({ example: 'admin@example.com' })
  @IsEmail()
  @NormalizeEmail()
  email!: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(128) password!: string;
}

export class RegisterCustomerDto {
  @ApiProperty() @IsEmail() @NormalizeEmail() email!: string;
  @ApiProperty({ minLength: 10 })
  @IsString()
  @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE })
  password!: string;
  @ApiProperty()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  @Sanitize(120)
  fullName!: string;
  @ApiProperty({ example: '09073158159' }) @IsPhone() phone!: string;
}

export class RefreshDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  refreshToken!: string;
}

export class ForgotPasswordDto {
  @ApiProperty() @IsEmail() @NormalizeEmail() email!: string;
}

export class ResetPasswordDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) token!: string;
  @ApiProperty()
  @IsString()
  @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE })
  newPassword!: string;
}

export class ChangePasswordDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  currentPassword!: string;
  @ApiProperty()
  @IsString()
  @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE })
  newPassword!: string;
}

export class UpdateMyProfileDto {
  @ApiProperty({ maxLength: 80 })
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  @Sanitize(80)
  firstName!: string;

  @ApiProperty({ maxLength: 80 })
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  @Sanitize(80)
  lastName!: string;

  @ApiProperty({ example: '09073158159' })
  @IsPhone()
  phone!: string;
}

export class LogoutDto {
  @ApiPropertyOptional({
    description: 'Refresh token whose session should be ended',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  refreshToken?: string;
}
