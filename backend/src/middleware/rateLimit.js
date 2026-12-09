/**
 * Minimal in-memory fixed-window counter. One Render instance = one process, so this is
 * enough for OTP abuse limits. If the backend ever runs on several instances, move this
 * to Postgres/Redis.
 */
const buckets = new Map();

/** Count one hit for `key`. Returns false when the limit for the window is exceeded. */
function hit(key, limit, windowMs) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    b = { count: 0, resetAt: now + windowMs };
    buckets.set(key, b);
  }
  b.count += 1;
  return b.count <= limit;
}

function reset() {
  buckets.clear();
}

// Drop expired buckets now and then so memory doesn't grow forever.
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
}, 10 * 60 * 1000).unref();

module.exports = { hit, reset };
