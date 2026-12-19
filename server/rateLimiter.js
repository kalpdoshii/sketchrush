import { RATE_LIMITS } from './config.js';

/**
 * Per-socket sliding-window rate limiter.
 * Stores recent timestamps per event inside a WeakMap so disconnected sockets GC cleanly.
 */
export function createRateLimiter(overrides = {}) {
  const rules = { ...RATE_LIMITS, ...overrides };
  const buckets = new WeakMap();

  function allow(socket, eventName) {
    const rule = rules[eventName];
    if (!rule) return true;

    let perEvent = buckets.get(socket);
    if (!perEvent) {
      perEvent = new Map();
      buckets.set(socket, perEvent);
    }

    const now = Date.now();
    const cutoff = now - rule.windowMs;
    const timestamps = (perEvent.get(eventName) || []).filter(t => t > cutoff);
    if (timestamps.length >= rule.max) {
      perEvent.set(eventName, timestamps);
      return false;
    }

    timestamps.push(now);
    perEvent.set(eventName, timestamps);
    return true;
  }

  return { allow };
}
