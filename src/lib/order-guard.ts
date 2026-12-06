// 🛡️ 가맹점 오터치(0.4초) 및 중복 요청(Idempotency Key) 방어 공통 모듈
// 웨이브(Wave)가 아래 두 함수를 구현하여 격리 빌드 검증을 통과합니다.

const MAX_TRACKED_KEYS = 200;
const STALE_ENTRY_MIN_MS = 60000;
const MAX_IDEMPOTENCY_KEY_LENGTH = 120;

export function createRapidTouchGuard(defaultWindowMs = 400): (key: string, windowMs?: number) => boolean {
  const baseWindowMs =
    typeof defaultWindowMs === 'number' && Number.isFinite(defaultWindowMs)
      ? Math.max(0, defaultWindowMs)
      : 400;
  const lastTouchMap = new Map<string, number>();

  return (key: string, windowMs?: number): boolean => {
    const effectiveWindowMs =
      typeof windowMs === 'number' && Number.isFinite(windowMs)
        ? Math.max(0, windowMs)
        : baseWindowMs;

    if (effectiveWindowMs <= 0) {
      return false;
    }

    const now = Date.now();
    const lastTouchAt = lastTouchMap.get(key);

    if (lastTouchAt !== undefined) {
      const elapsedMs = now - lastTouchAt;
      if (elapsedMs >= 0 && elapsedMs < effectiveWindowMs) {
        return true;
      }
    }

    lastTouchMap.set(key, now);

    if (lastTouchMap.size > MAX_TRACKED_KEYS) {
      const staleThresholdMs = Math.max(baseWindowMs, effectiveWindowMs, STALE_ENTRY_MIN_MS);
      lastTouchMap.forEach((trackedAt, trackedKey) => {
        if (now - trackedAt >= staleThresholdMs) {
          lastTouchMap.delete(trackedKey);
        }
      });
    }

    return false;
  };
}

export function extractIdempotencyKey(bodyClientRequestId: unknown, headerIdempotencyKey: string | null): string {
  const bodyKey = typeof bodyClientRequestId === 'string' ? bodyClientRequestId.trim() : '';
  if (bodyKey.length > 0) {
    return bodyKey.slice(0, MAX_IDEMPOTENCY_KEY_LENGTH);
  }

  const headerKey = typeof headerIdempotencyKey === 'string' ? headerIdempotencyKey.trim() : '';
  if (headerKey.length > 0) {
    return headerKey.slice(0, MAX_IDEMPOTENCY_KEY_LENGTH);
  }

  return '';
}
