import regularFont from '../assets/fonts/LiberationSerif-Regular.ttf';
import boldFont from '../assets/fonts/LiberationSerif-Bold.ttf';
import notoRegularFont from '../assets/fonts/NotoSans-Regular.ttf';
import notoBoldFont from '../assets/fonts/NotoSans-Bold.ttf';
import { setWorkerPdfFonts } from './services/worker-fonts';

interface HyperdriveBinding {
  connectionString: string;
}

interface WorkerEnv {
  HYPERDRIVE?: HyperdriveBinding;
  DATABASE_URL?: string;
  WEB_ORIGIN: string;
  CLOUDINARY_URL?: string;
  EXPO_ACCESS_TOKEN?: string;
  ALLOW_MISSING_HANDLERS?: string;
}

interface ScheduledEvent {
  cron: string;
}

type ApiAppModule = typeof import('./app');
type DatabaseModule = typeof import('./db/kysely');
type WorkerJobsModule = typeof import('./jobs/worker-jobs');

let apiAppPromise: Promise<ReturnType<ApiAppModule['createApp']>> | undefined;
let databaseModulePromise: Promise<DatabaseModule> | undefined;
let workerJobsPromise: Promise<WorkerJobsModule> | undefined;

setWorkerPdfFonts({
  regular: regularFont,
  bold: boldFont,
  notoRegular: notoRegularFont,
  notoBold: notoBoldFont,
});

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const databaseUrl = configureRuntime(env);
    const [app, database] = await Promise.all([
      apiAppPromise ??= import('./app').then(({ createApp }) => createApp()),
      databaseModulePromise ??= import('./db/kysely'),
    ]);
    return database.withRequestDatabase(databaseUrl, async () => await app.fetch(request));
  },

  async scheduled(event: ScheduledEvent, env: WorkerEnv): Promise<void> {
    const databaseUrl = configureRuntime(env);
    const [jobs, database] = await Promise.all([
      workerJobsPromise ??= import('./jobs/worker-jobs'),
      databaseModulePromise ??= import('./db/kysely'),
    ]);
    await database.withRequestDatabase(databaseUrl, async () => {
      if (event.cron === '* * * * *') await jobs.runPushJob();
      if (event.cron === '*/5 * * * *') await jobs.runReminderJobs();
    });
  },
};

function configureRuntime(env: WorkerEnv): string {
  const databaseUrl = env.HYPERDRIVE?.connectionString ?? env.DATABASE_URL ?? process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('Thiếu binding Hyperdrive hoặc DATABASE_URL cho môi trường phát triển');

  process.env.DATABASE_URL = databaseUrl;
  process.env.WEB_ORIGIN = env.WEB_ORIGIN;
  process.env.CLOUDINARY_URL = env.CLOUDINARY_URL ?? '';
  process.env.EXPO_ACCESS_TOKEN = env.EXPO_ACCESS_TOKEN ?? '';
  process.env.RUN_JOBS = 'false';
  process.env.ALLOW_MISSING_HANDLERS = env.ALLOW_MISSING_HANDLERS ?? 'false';
  process.env.VINACON_CLOUDFLARE_WORKER = 'true';
  return databaseUrl;
}
