import {
  Controller,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Ctx, Roles, type RequestContext } from '../../common/decorators/index.js';
import { ADMIN_ROLES } from '../../common/roles.js';
import { AuditService } from '../audit-logs/audit.service.js';
import { MAX_UPLOAD_BYTES, UploadsService } from './uploads.service.js';

@ApiTags('Uploads')
@ApiBearerAuth()
@Roles(...ADMIN_ROLES)
@Controller('admin/uploads')
export class UploadsController {
  constructor(
    private readonly uploads: UploadsService,
    private readonly audit: AuditService,
  ) {}

  @Post('images')
  @ApiOperation({
    summary:
      'Upload an image (JPEG/PNG/WebP/AVIF, ≤ 5 MB) to S3-compatible storage; returns its public URL',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
      required: ['file'],
    },
  })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
    }),
  )
  async uploadImage(
    @UploadedFile()
    file:
      | { buffer: Buffer; mimetype: string; size: number; originalname: string }
      | undefined,
    @Query('folder') folder: string | undefined,
    @Ctx() ctx: RequestContext,
  ) {
    const result = await this.uploads.uploadImage(file, folder);
    await this.audit.log(ctx, {
      action: 'upload.image',
      entityType: 'Upload',
      entityId: result.key,
    });
    return result;
  }
}
