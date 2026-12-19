import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { randomUUID } from 'node:crypto';
import type { Env } from '../../config/env.validation.js';

const ALLOWED: Record<string, { ext: string; magic: (b: Buffer) => boolean }> =
  {
    'image/jpeg': {
      ext: 'jpg',
      magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
    },
    'image/png': {
      ext: 'png',
      magic: (b) =>
        b
          .subarray(0, 8)
          .equals(
            Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
          ),
    },
    'image/webp': {
      ext: 'webp',
      magic: (b) =>
        b.subarray(0, 4).toString('ascii') === 'RIFF' &&
        b.subarray(8, 12).toString('ascii') === 'WEBP',
    },
    'image/avif': {
      ext: 'avif',
      magic: (b) => b.subarray(4, 12).toString('ascii').startsWith('ftypavi'),
    },
  };

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

@Injectable()
export class UploadsService {
  private readonly logger = new Logger(UploadsService.name);
  private readonly client?: S3Client;
  private readonly bucket?: string;
  private readonly publicUrl?: string;

  constructor(config: ConfigService<Env, true>) {
    const get = <K extends keyof Env>(k: K) =>
      config.get(k, { infer: true }) as Env[K];
    this.bucket = get('S3_BUCKET');
    const neonEndpoint = get('AWS_ENDPOINT_URL_S3');
    const endpoint = neonEndpoint ?? get('S3_ENDPOINT');
    this.publicUrl =
      get('S3_PUBLIC_URL')?.replace(/\/$/, '') ??
      (neonEndpoint && this.bucket
        ? `${neonEndpoint.replace(/\/$/, '')}/${this.bucket}`
        : undefined);
    const accessKeyId = get('AWS_ACCESS_KEY_ID') ?? get('S3_ACCESS_KEY_ID');
    const secretAccessKey =
      get('AWS_SECRET_ACCESS_KEY') ?? get('S3_SECRET_ACCESS_KEY');
    if (this.bucket && accessKeyId && secretAccessKey) {
      this.client = new S3Client({
        region: get('AWS_REGION') ?? get('S3_REGION') ?? 'auto',
        endpoint,
        forcePathStyle:
          Boolean(neonEndpoint) || get('S3_FORCE_PATH_STYLE') === 'true',
        credentials: {
          accessKeyId,
          secretAccessKey,
        },
      });
    }
  }

  isConfigured() {
    return Boolean(this.client && this.bucket && this.publicUrl);
  }

  async uploadImage(
    file:
      | { buffer: Buffer; mimetype: string; size: number; originalname: string }
      | undefined,
    folder = 'general',
  ) {
    if (!this.client || !this.bucket || !this.publicUrl) {
      throw new ServiceUnavailableException(
        'File storage is not configured (set the S3_* environment variables)',
      );
    }
    if (!file)
      throw new BadRequestException(
        'No file uploaded (use multipart field "file")',
      );
    const type = ALLOWED[file.mimetype];
    if (!type)
      throw new BadRequestException(
        'Only JPEG, PNG, WebP or AVIF images are allowed',
      );
    if (file.size > MAX_UPLOAD_BYTES)
      throw new BadRequestException('Image must be 5 MB or smaller');
    // The declared MIME type is client-controlled; confirm the bytes really are that image format.
    if (!type.magic(file.buffer))
      throw new BadRequestException(
        'File content does not match its declared image type',
      );
    const safeFolder =
      folder
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '')
        .slice(0, 30) || 'general';
    const key = `uploads/${safeFolder}/${randomUUID()}.${type.ext}`;
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: file.buffer,
          ContentType: file.mimetype,
          CacheControl: 'public, max-age=31536000, immutable',
        }),
      );
    } catch (err) {
      this.logger.error(`S3 upload failed: ${(err as Error).message}`);
      throw new ServiceUnavailableException(
        'Could not store the file. Please try again.',
      );
    }
    return {
      key,
      url: `${this.publicUrl}/${key}`,
      contentType: file.mimetype,
      size: file.size,
    };
  }
}
