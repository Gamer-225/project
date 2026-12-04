import crypto from 'crypto';
import type {NextFunction, Request, Response} from 'express';

interface BucketEntry {
  count: number;
  resetAt: number;
}

/**
 * Privacy-preserving sliding-window rate limiter.
 * Client IP addresses are keyed using a boot-time random HMAC salt in RAM
 * so raw IPs are never stored in memory tables or logs.
 */
export class EphemeralRateLimiter {
  private readonly buckets = new Map<string, BucketEntry>();
  private readonly hmacSalt = crypto.randomBytes(32);
  private readonly windowMs: number;
  private readonly maxRequests: number;
  private readonly maxEntries: number;

  constructor(options: {windowMs: number; maxRequests: number; maxEntries?: number}) {
    this.windowMs = options.windowMs;
    this.maxRequests = options.maxRequests;
    this.maxEntries = options.maxEntries ?? 10_000;
  }

  private hashKey(rawKey: string): string {
    return crypto.createHmac('sha256', this.hmacSalt).update(rawKey).digest('hex');
  }

  public consume(rawKey: string, now = Date.now()): {allowed: boolean; retryAfterSeconds: number} {
    const hashed = this.hashKey(rawKey);
    const existing = this.buckets.get(hashed);

    if (!existing || existing.resetAt <= now) {
      if (this.buckets.size >= this.maxEntries) {
        this.prune(now);
      }
      this.buckets.set(hashed, {count: 1, resetAt: now + this.windowMs});
      return {allowed: true, retryAfterSeconds: 0};
    }

    if (existing.count >= this.maxRequests) {
      const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      return {allowed: false, retryAfterSeconds};
    }

    existing.count += 1;
    return {allowed: true, retryAfterSeconds: 0};
  }

  public prune(now = Date.now()): void {
    for (const [key, entry] of this.buckets.entries()) {
      if (entry.resetAt <= now) {
        this.buckets.delete(key);
      }
    }
  }
}

export function createHttpRateMiddleware(options: {windowMs: number; maxRequests: number}) {
  const limiter = new EphemeralRateLimiter(options);

  return (req: Request, res: Response, next: NextFunction): void => {
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const result = limiter.consume(key);
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSeconds));
      res.status(429).json({
        error: 'Too many requests. Please wait before retrying.',
      });
      return;
    }
    next();
  };
}
