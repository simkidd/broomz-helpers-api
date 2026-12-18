import { Body, Controller, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { RoleName } from '../../generated/prisma/client.js';
import {
  CurrentUser,
  Ctx,
  Public,
  Roles,
  type AuthUser,
  type RequestContext,
} from '../../common/decorators/index.js';
import { AuthService } from './auth.service.js';
import {
  ChangePasswordDto,
  ForgotPasswordDto,
  LoginDto,
  LogoutDto,
  RefreshDto,
  RegisterCustomerDto,
  ResetPasswordDto,
  UpdateMyProfileDto,
} from './dto/auth.dto.js';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  @HttpCode(200)
  @Post('login')
  @ApiOperation({
    summary:
      'Sign in (staff, admins and customers). Returns access + refresh tokens.',
  })
  login(@Body() dto: LoginDto, @Ctx() ctx: RequestContext) {
    return this.auth.login(dto.email, dto.password, ctx);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('register')
  @ApiOperation({
    summary:
      'Create an optional customer account (guest bookings need no account)',
  })
  register(@Body() dto: RegisterCustomerDto, @Ctx() ctx: RequestContext) {
    return this.auth.registerCustomer(dto, ctx);
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @HttpCode(200)
  @Post('refresh')
  @ApiOperation({
    summary:
      'Exchange a refresh token for a new pair (rotation; reuse revokes the session)',
  })
  refresh(@Body() dto: RefreshDto, @Ctx() ctx: RequestContext) {
    return this.auth.refresh(dto.refreshToken, ctx);
  }

  @Public()
  @HttpCode(200)
  @Post('logout')
  @ApiOperation({
    summary: 'End the session that owns the supplied refresh token',
  })
  logout(@Body() dto: LogoutDto, @Ctx() ctx: RequestContext) {
    return this.auth.logout(dto.refreshToken, ctx);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(200)
  @Post('forgot-password')
  @ApiOperation({
    summary:
      'Email a password reset link (same response whether or not the account exists)',
  })
  forgot(@Body() dto: ForgotPasswordDto, @Ctx() ctx: RequestContext) {
    return this.auth.forgotPassword(dto.email, ctx);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post('reset-password')
  @ApiOperation({ summary: 'Set a new password using a reset token' })
  reset(@Body() dto: ResetPasswordDto, @Ctx() ctx: RequestContext) {
    return this.auth.resetPassword(dto.token, dto.newPassword, ctx);
  }

  @ApiBearerAuth()
  @HttpCode(200)
  @Post('change-password')
  @ApiOperation({ summary: 'Change the current password' })
  change(
    @CurrentUser() user: AuthUser,
    @Body() dto: ChangePasswordDto,
    @Ctx() ctx: RequestContext,
  ) {
    return this.auth.changePassword(
      user.id,
      dto.currentPassword,
      dto.newPassword,
      ctx,
    );
  }

  @ApiBearerAuth()
  @Get('me')
  @ApiOperation({ summary: 'Current account' })
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id);
  }

  @ApiBearerAuth()
  @Roles(RoleName.CUSTOMER)
  @Patch('me')
  @ApiOperation({ summary: 'Update the current customer profile' })
  updateMe(
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateMyProfileDto,
    @Ctx() ctx: RequestContext,
  ) {
    return this.auth.updateMyProfile(user.id, dto, ctx);
  }
}
