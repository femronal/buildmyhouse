export const PROD_ADMIN_APP_URL = 'https://admin.buildmyhouse.app';

const DEV_ADMIN_APP_URL = 'http://localhost:3001';
const MISSING_VALUES = new Set(['null', 'undefined', 'none']);

export type AdminAppConfigReader = {
  get: (key: string) => unknown;
} | null | undefined;

export type ResolveAdminAppUrlOptions = {
  env?: string;
  warn?: (message: string) => void;
};

function readConfigValue(config: AdminAppConfigReader, key: string): unknown {
  if (config) return config.get(key);
  return process.env[key];
}

function normalizeAdminAppUrl(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim().replace(/\/+$/, '');
  if (!trimmed || MISSING_VALUES.has(trimmed.toLowerCase())) return null;
  return trimmed;
}

function hostnameOf(value: string): string | null {
  for (const candidate of [value, `http://${value}`]) {
    try {
      return new URL(candidate).hostname.replace(/^\[|\]$/g, '').toLowerCase();
    } catch {
      // Try the next spelling of the same value.
    }
  }
  return null;
}

function isLoopbackUrl(value: string): boolean {
  const host = hostnameOf(value);
  return host === 'localhost' || host === '127.0.0.1';
}

function nodeEnv(config: AdminAppConfigReader, options?: ResolveAdminAppUrlOptions): string | undefined {
  if (options && options.env !== undefined) return options.env;
  if (process.env.NODE_ENV) return process.env.NODE_ENV;
  const fromConfig = config?.get('NODE_ENV');
  if (fromConfig === undefined || fromConfig === null) return undefined;
  return String(fromConfig);
}

function warnFallback(options: ResolveAdminAppUrlOptions | undefined, fallback: string) {
  const message = `ADMIN_DASHBOARD_URL / ADMIN_APP_URL was missing or invalid. Falling back to ${fallback}.`;
  if (options?.warn) options.warn(message);
  else console.warn(message);
}

export function resolveAdminAppBaseUrl(
  config?: AdminAppConfigReader,
  options?: ResolveAdminAppUrlOptions,
): string {
  const production = nodeEnv(config, options) === 'production';
  const usable = ['ADMIN_DASHBOARD_URL', 'ADMIN_APP_URL']
    .map((key) => normalizeAdminAppUrl(readConfigValue(config, key)))
    .find((value): value is string => Boolean(value) && !(production && isLoopbackUrl(value)));

  if (usable) return usable;

  const fallback = production ? PROD_ADMIN_APP_URL : DEV_ADMIN_APP_URL;
  warnFallback(options, fallback);
  return fallback;
}

export function adminInviteAcceptUrl(
  rawToken: string,
  config?: AdminAppConfigReader,
  options?: ResolveAdminAppUrlOptions,
): string {
  return `${resolveAdminAppBaseUrl(config, options)}/accept-invite?token=${rawToken}`;
}
