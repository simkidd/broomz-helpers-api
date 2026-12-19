import { plainToInstance, Transform } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
  validateSync,
} from 'class-validator';

export enum NodeEnv {
  Development = 'development',
  Test = 'test',
  Production = 'production',
}

const emptyToUndefined = () =>
  Transform(({ value }) => (value === '' ? undefined : value));

/**
 * Every environment variable the API reads. Validated once at boot so a
 * misconfigured deployment fails immediately instead of at the first request.
 */
export class Env {
  @IsEnum(NodeEnv) NODE_ENV: NodeEnv = NodeEnv.Development;
  @Transform(({ value }) =>
    value === undefined || value === '' ? 3000 : Number(value),
  )
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT: number = 3000;

  @IsString() @MinLength(1) DATABASE_URL!: string;
  @IsString() @MinLength(1) API_PATH!: string;
  @IsOptional() @emptyToUndefined() @IsString() DIRECT_URL?: string;

  /** One or more comma-separated browser origins allowed by CORS. */
  @IsString() @MinLength(1) FRONTEND_URL: string = 'http://localhost:3001';

  @IsString()
  @MinLength(32, {
    message: 'JWT_ACCESS_SECRET must be at least 32 characters',
  })
  JWT_ACCESS_SECRET!: string;
  @IsOptional() @emptyToUndefined() @IsString() JWT_ACCESS_TTL?: string; // e.g. 15m
  @IsOptional()
  @emptyToUndefined()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  REFRESH_TOKEN_TTL_DAYS?: number;
  @IsOptional()
  @emptyToUndefined()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(5)
  PASSWORD_RESET_TTL_MINUTES?: number;

  // Paystack
  @IsOptional() @emptyToUndefined() @IsString() PAYSTACK_SECRET_KEY?: string;
  @IsOptional() @emptyToUndefined() @IsString() PAYSTACK_PUBLIC_KEY?: string;
  @IsOptional() @emptyToUndefined() @IsString() PAYSTACK_BASE_URL?: string;
  /** Where Paystack sends the customer after checkout. Defaults to FRONTEND_URL + /booking/confirmation */
  @IsOptional() @emptyToUndefined() @IsString() PAYSTACK_CALLBACK_URL?: string;

  // Email (Resend)
  @IsOptional() @emptyToUndefined() @IsString() RESEND_API_KEY?: string;
  @IsOptional() @emptyToUndefined() @IsString() EMAIL_FROM?: string;

  // WhatsApp Business (Meta Cloud API). WHATSAPP_PROVIDER=none disables it.
  @IsOptional()
  @emptyToUndefined()
  @IsEnum(['none', 'meta'])
  WHATSAPP_PROVIDER?: 'none' | 'meta';
  @IsOptional() @emptyToUndefined() @IsString() WHATSAPP_ACCESS_TOKEN?: string;
  @IsOptional()
  @emptyToUndefined()
  @IsString()
  WHATSAPP_PHONE_NUMBER_ID?: string;
  @IsOptional() @emptyToUndefined() @IsString() WHATSAPP_API_VERSION?: string;
  @IsOptional() @emptyToUndefined() @IsString() WHATSAPP_USE_TEMPLATES?: string; // "true" to send approved templates
  @IsOptional()
  @emptyToUndefined()
  @IsString()
  WHATSAPP_TEMPLATE_LANGUAGE?: string;

  // S3-compatible storage (AWS S3, Cloudflare R2, Backblaze B2, MinIO, …)
  @IsOptional() @emptyToUndefined() @IsString() AWS_ENDPOINT_URL_S3?: string;
  @IsOptional() @emptyToUndefined() @IsString() AWS_REGION?: string;
  @IsOptional() @emptyToUndefined() @IsString() AWS_ACCESS_KEY_ID?: string;
  @IsOptional() @emptyToUndefined() @IsString() AWS_SECRET_ACCESS_KEY?: string;
  @IsOptional() @emptyToUndefined() @IsString() S3_ENDPOINT?: string;
  @IsOptional() @emptyToUndefined() @IsString() S3_REGION?: string;
  @IsOptional() @emptyToUndefined() @IsString() S3_BUCKET?: string;
  @IsOptional() @emptyToUndefined() @IsString() S3_ACCESS_KEY_ID?: string;
  @IsOptional() @emptyToUndefined() @IsString() S3_SECRET_ACCESS_KEY?: string;
  @IsOptional() @emptyToUndefined() @IsString() S3_PUBLIC_URL?: string;
  @IsOptional() @emptyToUndefined() @IsString() S3_FORCE_PATH_STYLE?: string;

  // Rate limiting
  @IsOptional()
  @emptyToUndefined()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  THROTTLE_LIMIT?: number;
  @IsOptional()
  @emptyToUndefined()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  THROTTLE_TTL_SECONDS?: number;

  // Seeding
  @IsOptional() @emptyToUndefined() @IsString() SEED_SUPER_ADMIN_EMAIL?: string;
  @IsOptional()
  @emptyToUndefined()
  @IsString()
  SEED_SUPER_ADMIN_PASSWORD?: string;
}

export function validateEnv(raw: Record<string, unknown>): Env {
  const env = plainToInstance(Env, raw, { enableImplicitConversion: false });
  const errors = validateSync(env, {
    skipMissingProperties: false,
    whitelist: false,
  });
  if (errors.length > 0) {
    const lines = errors.flatMap((e) =>
      Object.values(e.constraints ?? {}).map((m) => `  - ${m}`),
    );
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  if (env.NODE_ENV === NodeEnv.Production) {
    if (env.JWT_ACCESS_SECRET.includes('change-me')) {
      throw new Error(
        'Invalid environment configuration:\n  - JWT_ACCESS_SECRET still has the example value',
      );
    }
  }
  return env;
}

export type AppConfig = Env;
