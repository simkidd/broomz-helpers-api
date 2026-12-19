import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DeleteObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { randomUUID } from 'node:crypto';
import type { Env } from '../../config/env.validation.js';

const ALLOWED = [
  {
    contentType: 'image/jpeg',
    ext: 'jpg',
    magic: (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  {
    contentType: 'image/png',
    ext: 'png',
    magic: (b: Buffer) =>
      b
        .subarray(0, 8)
        .equals(
          Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        ),
  },
  {
    contentType: 'image/webp',
    ext: 'webp',
    magic: (b: Buffer) =>
      b.subarray(0, 4).toString('ascii') === 'RIFF' &&
      b.subarray(8, 12).toString('ascii') === 'WEBP',
  },
  {
    contentType: 'image/avif',
    ext: 'avif',
    magic: (b: Buffer) => b.subarray(4, 12).toString('ascii').startsWith('ftypavi'),
  },
];

export function detectImageType(buffer: Buffer) {
  return ALLOWED.find(({ magic }) => magic(buffer));
}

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
    const type = detectImageType(file.buffer);
    if (!type)
      throw new BadRequestException(
        'File must be a valid JPEG, PNG, WebP or AVIF image',
      );
    if (file.size > MAX_UPLOAD_BYTES)
      throw new BadRequestException('Image must be 5 MB or smaller');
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
          ContentType: type.contentType,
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
      contentType: type.contentType,
      size: file.size,
    };
  }

  async deleteStoredImages(urls: string[]) {
    const keys = [
      ...new Set(
        urls
          .map((url) => this.keyFromPublicUrl(url))
          .filter((key): key is string => key !== null),
      ),
    ];
    if (keys.length === 0) return;

    const client = this.client;
    const bucket = this.bucket;
    if (!client || !bucket)
      throw new ServiceUnavailableException(
        'File storage is not configured; stored images could not be deleted.',
      );

    const results = await Promise.allSettled(
      keys.map((key) =>
        client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })),
      ),
    );
    const failures = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    if (failures.length > 0) {
      for (const failure of failures) {
        const message =
          failure.reason instanceof Error
            ? failure.reason.message
            : String(failure.reason);
        this.logger.error(`S3 image deletion failed: ${message}`);
      }
      throw new ServiceUnavailableException(
        'Could not delete stored product images. The product was not deleted.',
      );
    }
  }

  private keyFromPublicUrl(url: string): string | null {
    if (!this.publicUrl) return null;
    const prefix = `${this.publicUrl}/`;
    if (!url.startsWith(prefix)) return null;

    const key = url.slice(prefix.length);
    return /^uploads\/[a-z0-9-]{1,30}\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp|avif)$/i.test(
      key,
    )
      ? key
      : null;
  }
}
