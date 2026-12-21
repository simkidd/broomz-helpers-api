import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  Ctx,
  Public,
  Roles,
  type RequestContext,
} from '../../common/decorators/index.js';
import { RoleName } from '../../generated/prisma/client.js';
import { UpdateSettingsDto } from './dto/settings.dto.js';
import { SettingsService } from './settings.service.js';

@ApiTags('Settings')
@Controller()
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Public()
  @Get('settings/public')
  @ApiOperation({
    summary:
      'Public business information (contact details, timezone, booking limits)',
  })
  getPublic() {
    return this.settings.getPublic();
  }

  @ApiBearerAuth()
  @Roles(RoleName.SUPER_ADMIN)
  @Get('admin/settings')
  @ApiOperation({ summary: 'Full business settings' })
  get() {
    return this.settings.get();
  }

  @ApiBearerAuth()
  @Roles(RoleName.SUPER_ADMIN)
  @Patch('admin/settings')
  @ApiOperation({ summary: 'Update business settings (Super Admin)' })
  update(@Body() dto: UpdateSettingsDto, @Ctx() ctx: RequestContext) {
    return this.settings.update(dto, ctx);
  }
}
