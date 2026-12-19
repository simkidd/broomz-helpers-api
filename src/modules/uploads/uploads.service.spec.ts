import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env.validation.js';
import { UploadsService } from './uploads.service.js';

describe('UploadsService', () => {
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
});
