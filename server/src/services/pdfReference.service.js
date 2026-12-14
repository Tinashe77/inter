const INVALID_PDF_MARKERS = new Set([
  'failed',
  'fail',
  'error',
  'false',
  'null',
  'undefined',
  'not generated',
  'not available'
]);

export function isUsablePdfReference(value) {
  const candidate = String(value || '').trim();
  if (!candidate || INVALID_PDF_MARKERS.has(candidate.toLowerCase())) return false;
  try {
    const resolved = new URL(candidate, 'https://placeholder.invalid');
    return ['http:', 'https:'].includes(resolved.protocol)
      && resolved.pathname !== '/FAILED';
  } catch {
    return false;
  }
}

export function resolveSlisPdfReference(value, slisBaseUrl) {
  if (!isUsablePdfReference(value)) return null;
  const resolvedUrl = new URL(String(value).trim(), slisBaseUrl);
  if (['localhost', '127.0.0.1'].includes(resolvedUrl.hostname)) {
    const slisBase = new URL(slisBaseUrl);
    resolvedUrl.protocol = slisBase.protocol;
    resolvedUrl.host = slisBase.host;
  }
  return resolvedUrl.toString();
}

export function isPdfContentType(value) {
  return String(value || '').toLowerCase().includes('application/pdf');
}
