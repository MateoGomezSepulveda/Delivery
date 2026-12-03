export function parseAllowedOrigins(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function isOriginAllowed(
  origin: string | undefined,
  allowedOrigins: string[],
  nodeEnv: string | undefined = process.env.NODE_ENV,
): boolean {
  // Apps móviles nativas (React Native / Expo), Postman y llamadas server-to-server no envían Origin
  if (!origin) return true;

  const normalizedOrigin = origin.trim().replace(/\/+$/, '').toLowerCase();
  const isProduction = nodeEnv === 'production';

  if (allowedOrigins.length === 0) {
    return !isProduction;
  }

  if (!isProduction && allowedOrigins.includes('*')) {
    return true;
  }

  return allowedOrigins.some(
    (allowed) => allowed.toLowerCase() === normalizedOrigin,
  );
}

export type CorsOriginCallback = (err: Error | null, allow?: boolean) => void;

export function createCorsOriginValidator(
  allowedOriginsProvider: () => string[] = () =>
    parseAllowedOrigins(process.env.ALLOWED_ORIGINS),
  nodeEnvProvider: () => string | undefined = () => process.env.NODE_ENV,
) {
  return (origin: string | undefined, callback: CorsOriginCallback): void => {
    const allowed = isOriginAllowed(
      origin,
      allowedOriginsProvider(),
      nodeEnvProvider(),
    );
    if (allowed) {
      callback(null, true);
      return;
    }
    callback(new Error(`Origen CORS no autorizado: ${origin}`), false);
  };
}
