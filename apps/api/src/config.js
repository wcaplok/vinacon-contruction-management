import { z } from 'zod';
const envSchema = z.object({
    DATABASE_URL: z.string().url().default('postgres://vinacon_api:dev@localhost:5432/vinacon'),
    PORT: z.coerce.number().int().positive().default(3000),
    WEB_ORIGIN: z.string().url().default('http://localhost:8081'),
    STORAGE_DIR: z.string().default('./storage'),
    RUN_JOBS: z.string().default('true').transform((value) => value === 'true'),
    ALLOW_MISSING_HANDLERS: z.string().default('true').transform((value) => value === 'true'),
});
export const config = envSchema.parse(process.env);
