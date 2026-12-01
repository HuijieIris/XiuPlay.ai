import { createHash } from 'node:crypto';

export type DeliveryFailureCategory = 'code' | 'asset' | 'config' | 'environment'
  | 'permission' | 'network' | 'service' | 'review';

export interface DeliveryFailure {
  category: DeliveryFailureCategory;
  code: string;
  message: string;
  recovery: 'repair' | 'retry' | 'unblock';
}

export class DeliveryBlockedError extends Error {
  constructor(readonly failures: readonly DeliveryFailure[]) {
    super(failures.map(failure => failure.message).join('\n'));
    this.name = 'DeliveryBlockedError';
  }
}

export function classifyDeliveryFailure(error: unknown, fallback: DeliveryFailureCategory = 'code'): DeliveryFailure {
  const cause = error instanceof Error ? error : new Error(String(error));
  const message = cause.message;
  const errno = 'code' in cause ? String(cause.code) : '';
  const status = 'status' in cause ? String(cause.status) : '';
  const make = (category: DeliveryFailureCategory, code: string, recovery: DeliveryFailure['recovery']) =>
    ({ category, code, message, recovery });
  if (/^(EACCES|EPERM|EROFS)$/u.test(errno) || /permission denied|access denied|sandbox denied|operation not permitted/iu.test(message)) {
    return make('permission', 'ACCESS_DENIED', 'unblock');
  }
  if (errno === 'ENOENT' && /spawn|exec/iu.test(message)) {
    return make('environment', 'EXECUTABLE_MISSING', 'unblock');
  }
  if (/^(ENOSPC|EMFILE|ENFILE)$/u.test(errno)) return make('environment', errno, 'unblock');
  if (/^(ENOTFOUND|EAI_AGAIN|ECONNRESET|ECONNREFUSED|ENETUNREACH|ETIMEDOUT)$/u.test(errno)
    || /\b(?:ENOTFOUND|EAI_AGAIN|ECONNRESET|ECONNREFUSED|ENETUNREACH|ETIMEDOUT)\b|fetch failed|network error/iu.test(message)) {
    return make('network', 'CONNECTION_FAILED', 'retry');
  }
  // Legacy provider errors expose statuses as text. Match the transport status,
  // not ambiguous words like “权限”, “账户” or “API key” in game findings.
  const providerStatus = status || message.match(/\b(?:HTTP|status(?: code)?)\s*[:=]?\s*(401|402|403|429|5\d\d)\b/iu)?.[1];
  if (providerStatus && /^(401|402|403|429|5\d\d)$/u.test(providerStatus)) {
    return make('service', `PROVIDER_${providerStatus}`, /^(429|5)/u.test(providerStatus) ? 'retry' : 'unblock');
  }
  if (/status_code:\s*(?:1004|1008|1039|2049|2056|2153)\b/u.test(message)) {
    return make('service', 'MINIMAX_REQUEST_BLOCKED', 'unblock');
  }
  return make(fallback, fallback.toUpperCase(), 'repair');
}

export function asDeliveryBlocker(error: unknown): DeliveryBlockedError | null {
  if (error instanceof DeliveryBlockedError) return error;
  const failure = classifyDeliveryFailure(error);
  return failure.recovery === 'repair' ? null : new DeliveryBlockedError([failure]);
}

export function categoryForFindings(findings: readonly string[]): DeliveryFailureCategory {
  if (findings.some(item => /(?:^|\b)(?:WEB_BUILD|GODOT_BUILD|PLAYTEST_EXPERIENCE):/u.test(item))) return 'code';
  if (findings.some(item => /(?:^|\b)(?:ASSET_|IMAGE_GENERATION|MINIMAX_MUSIC|VISUAL_COVERAGE)/u.test(item))) return 'asset';
  if (findings.some(item => /PLAYTEST_CONFIG:/u.test(item))) return 'config';
  return 'review';
}

export function deliveryFindingFingerprint(findings: readonly string[]): string {
  const normalized = new Set(findings.map(item => item.normalize('NFKC').toLowerCase()
    .replace(/\b\d{4}-\d{2}-\d{2}t[\d:.]+z\b/gu, '<timestamp>')
    .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27,}\b/gu, '<id>')
    .replace(/自动试玩评分\s*\d+\/100[。.]?/gu, '')
    .replace(/\s+/gu, ' ').trim()).filter(Boolean));
  return createHash('sha256').update([...normalized].sort().join('\n')).digest('hex');
}