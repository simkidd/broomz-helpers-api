import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  Ctx,
  Public,
  Roles,
  type RequestContext,
} from '../../common/decorators/index.js';
import { ADMIN_ROLES, MANAGEMENT_ROLES } from '../../common/roles.js';
import {
  CreateTestimonialDto,
  UpdateTestimonialDto,
} from './dto/testimonial.dto.js';
import { TestimonialsService } from './testimonials.service.js';

@ApiTags('Testimonials')
@Controller()
export class TestimonialsController {
  constructor(private readonly testimonials: TestimonialsService) {}

  @Public()
  @Get('testimonials')
  @ApiOperation({ summary: 'Published customer reviews (public)' })
  listPublic() {
    return this.testimonials.listPublic();
  }

  @ApiBearerAuth()
  @Roles(...MANAGEMENT_ROLES)
  @Get('admin/testimonials')
  listAdmin() {
    return this.testimonials.listAdmin();
  }

  @ApiBearerAuth()
  @Roles(...ADMIN_ROLES)
  @Post('admin/testimonials')
  create(@Body() dto: CreateTestimonialDto, @Ctx() ctx: RequestContext) {
    return this.testimonials.create(dto, ctx);
  }

  @ApiBearerAuth()
  @Roles(...ADMIN_ROLES)
  @Patch('admin/testimonials/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTestimonialDto,
    @Ctx() ctx: RequestContext,
  ) {
    return this.testimonials.update(id, dto, ctx);
  }

  @ApiBearerAuth()
  @Roles(...ADMIN_ROLES)
  @Delete('admin/testimonials/:id')
  remove(@Param('id', ParseUUIDPipe) id: string, @Ctx() ctx: RequestContext) {
    return this.testimonials.remove(id, ctx);
  }
}
