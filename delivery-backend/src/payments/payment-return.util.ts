const ALLOWED_MOBILE_PREFIXES = [
  'deliverypro://',
  'exp://',
  'exps://',
  'http://localhost:',
  'http://127.0.0.1:',
];

export type PaymentReturnOutcome = 'success' | 'failure' | 'pending';

export function isAllowedMobileReturnUrl(
  url?: string,
  allowedOrigins: string[] = [],
): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || /[\r\n\s]/.test(trimmed)) return false;

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('//')
  ) {
    return false;
  }

  if (ALLOWED_MOBILE_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
    return true;
  }

  // También se permiten orígenes explícitos de ALLOWED_ORIGINS / FRONTEND_URL
  try {
    const parsed = new URL(trimmed);
    const normalizedAllowed = allowedOrigins
      .map((origin) => origin.trim().replace(/\/+$/, '').toLowerCase())
      .filter(Boolean);
    return normalizedAllowed.includes(parsed.origin.toLowerCase());
  } catch {
    return false;
  }
}

export function isCustomMobileScheme(url?: string): boolean {
  if (!url) return false;
  const lower = url.trim().toLowerCase();
  return (
    lower.startsWith('deliverypro://') ||
    lower.startsWith('exp://') ||
    lower.startsWith('exps://')
  );
}

export function buildMobilePaymentTargetUrl(
  baseReturnUrl: string,
  outcome: PaymentReturnOutcome,
  params: URLSearchParams,
): string {
  const cleanBase = baseReturnUrl.trim().replace(/\/+$/, '');
  const alreadyHasOutcome = new RegExp(`/${outcome}$`, 'i').test(cleanBase);
  const pathUrl = alreadyHasOutcome ? cleanBase : `${cleanBase}/${outcome}`;
  const qs = params.toString();
  if (!qs) return pathUrl;
  return `${pathUrl}${pathUrl.includes('?') ? '&' : '?'}${qs}`;
}

export function buildPaymentMobileBridgeHtml(
  nonce: string,
  targetUrl: string,
  outcome: PaymentReturnOutcome,
): string {
  const safeTargetAttr = targetUrl
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const serializedTarget = JSON.stringify(targetUrl).replace(/</g, '\\u003c');

  const headline =
    outcome === 'success'
      ? 'Pago aprobado'
      : outcome === 'pending'
        ? 'Pago en validación'
        : 'Pago no completado';

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>DeliveryPro · ${headline}</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #020617;
      color: #F8FAFC;
      padding: 20px;
      text-align: center;
    }
    .card {
      max-width: 380px;
      width: 100%;
      background: #0F172A;
      border: 1px solid #1E293B;
      border-radius: 22px;
      padding: 28px 22px;
    }
    h1 { margin: 0 0 8px; font-size: 20px; color: #F97316; }
    p { margin: 0 0 18px; font-size: 14px; color: #94A3B8; line-height: 1.5; }
    a.btn {
      display: inline-block;
      background: #EA580C;
      color: #FFFFFF;
      text-decoration: none;
      font-weight: 700;
      font-size: 14px;
      padding: 13px 20px;
      border-radius: 14px;
    }
  </style>
</head>
<body>
  <div class="card">
    <h1>DeliveryPro · ${headline}</h1>
    <p>Regresando automáticamente a la aplicación DeliveryPro...</p>
    <a class="btn" href="${safeTargetAttr}">Volver a DeliveryPro</a>
  </div>
  <script nonce="${nonce}">
    (function () {
      try {
        window.location.href = ${serializedTarget};
      } catch (_) {}
    })();
  </script>
</body>
</html>`;
}
