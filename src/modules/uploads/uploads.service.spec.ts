import { ConfigService } from '@nestjs/config';
import { DeleteObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type { Env } from '../../config/env.validation.js';
import { detectImageType, UploadsService } from './uploads.service.js';

describe('UploadsService', () => {
  it('detects the actual image format from file bytes', () => {
    expect(detectImageType(Buffer.from([0xff, 0xd8, 0xff, 0x00]))).toMatchObject({
      contentType: 'image/jpeg',
      ext: 'jpg',
    });
  });

  it('rejects unrecognized file contents', () => {
    expect(detectImageType(Buffer.from('not an image'))).toBeUndefined();
  });

  it('configures Neon S3 storage from AWS environment variables', () => {
    const values: Partial<Env> = {
      AWS_ENDPOINT_URL_S3: 'https://storage.example.neon.tech',
      AWS_ACCESS_KEY_ID: 'test-access-key',
      AWS_SECRET_ACCESS_KEY: 'test-secret-key',
      AWS_REGION: 'us-east-2',
      S3_BUCKET: 'assets',
    };
    const config = {
      get: (key: keyof Env) => values[key],
    } as unknown as ConfigService<Env, true>;

    const uploads = new UploadsService(config);

    expect(uploads.isConfigured()).toBe(true);
  });

  it('deletes only uploaded objects owned by the configured bucket', async () => {
    const values: Partial<Env> = {
      AWS_ENDPOINT_URL_S3: 'https://storage.example.neon.tech',
      AWS_ACCESS_KEY_ID: 'test-access-key',
      AWS_SECRET_ACCESS_KEY: 'test-secret-key',
      AWS_REGION: 'us-east-2',
      S3_BUCKET: 'assets',
    };
    const config = {
      get: (key: keyof Env) => values[key],
    } as unknown as ConfigService<Env, true>;
    const send = vi
      .spyOn(S3Client.prototype, 'send')
      .mockImplementation(async () => ({} as never));

    try {
      const uploads = new UploadsService(config);
      await uploads.deleteStoredImages([
        'https://storage.example.neon.tech/assets/uploads/products/550e8400-e29b-41d4-a716-446655440000.jpg',
        'https://external.example/image.jpg',
      ]);

      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.calls[0][0]).toBeInstanceOf(DeleteObjectCommand);
      expect(send.mock.calls[0][0].input).toMatchObject({
        Bucket: 'assets',
        Key: 'uploads/products/550e8400-e29b-41d4-a716-446655440000.jpg',
      });
    } finally {
      send.mockRestore();
    }
  });
});
