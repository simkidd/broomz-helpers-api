import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  Ctx,
  Public,
  Roles,
  type RequestContext,
} from '../../common/decorators/index.js';
import { MANAGEMENT_ROLES } from '../../common/roles.js';
import {
  CreateEnquiryDto,
  EnquiryQueryDto,
  UpdateEnquiryDto,
} from './dto/enquiry.dto.js';
import { EnquiriesService } from './enquiries.service.js';

@ApiTags('Enquiries')
@Controller()
export class EnquiriesController {
  constructor(private readonly enquiries: EnquiriesService) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('enquiries')
  @ApiOperation({ summary: 'Contact form / service enquiry (public)' })
  create(@Body() dto: CreateEnquiryDto, @Ctx() ctx: RequestContext) {
    return this.enquiries.create(dto, ctx);
  }

  @ApiBearerAuth()
  @Roles(...MANAGEMENT_ROLES)
  @Get('admin/enquiries')
  list(@Query() q: EnquiryQueryDto) {
    return this.enquiries.list(q);
  }

  @ApiBearerAuth()
  @Roles(...MANAGEMENT_ROLES)
  @Get('admin/enquiries/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.enquiries.get(id);
  }

  @ApiBearerAuth()
  @Roles(...MANAGEMENT_ROLES)
  @Patch('admin/enquiries/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEnquiryDto,
    @Ctx() ctx: RequestContext,
  ) {
    return this.enquiries.update(id, dto, ctx);
  }
}
