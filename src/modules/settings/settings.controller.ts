import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  Ctx,
  Public,
  Roles,
  type RequestContext,
} from '../../common/decorators/index.js';
import { ADMIN_ROLES, MANAGEMENT_ROLES } from '../../common/roles.js';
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
  @Roles(...MANAGEMENT_ROLES)
  @Get('admin/settings')
  @ApiOperation({ summary: 'Full business settings' })
  get() {
    return this.settings.get();
  }

  @ApiBearerAuth()
  @Roles(...ADMIN_ROLES)
  @Patch('admin/settings')
  @ApiOperation({ summary: 'Update business settings (Admin+)' })
  update(@Body() dto: UpdateSettingsDto, @Ctx() ctx: RequestContext) {
    return this.settings.update(dto, ctx);
  }
}
