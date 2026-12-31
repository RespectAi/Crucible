const requestBuckets = new Map<string, number[]>();
const MAX_TRACKED_KEYS = 2000;

export function extractClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  return "local";
}

export function checkRateLimit(
  key: string,
  maxRequests = 40,
  windowMs = 60_000
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - windowMs;
  const safeKey = key.trim() || "local";

  if (requestBuckets.size > MAX_TRACKED_KEYS) {
    for (const [bucketKey, timestamps] of requestBuckets.entries()) {
      const fresh = timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        requestBuckets.delete(bucketKey);
      } else {
        requestBuckets.set(bucketKey, fresh);
      }
    }
    while (requestBuckets.size >= MAX_TRACKED_KEYS) {
      const firstKey = requestBuckets.keys().next().value;
      if (firstKey === undefined) break;
      requestBuckets.delete(firstKey);
    }
  }

  const existing = requestBuckets.get(safeKey) ?? [];
  const active = existing.filter((ts) => ts > cutoff);

  if (active.length >= maxRequests) {
    requestBuckets.set(safeKey, active);
    const oldest = active[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    return { allowed: false, retryAfterSec };
  }

  active.push(now);
  requestBuckets.set(safeKey, active);
  return { allowed: true, retryAfterSec: 0 };
}

export function resetRateLimiter(): void {
  requestBuckets.clear();
}
