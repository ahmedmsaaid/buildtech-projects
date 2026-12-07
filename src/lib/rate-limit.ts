/**
 * A small in-memory limiter for public forms. It slows down a script hammering
 * one server instance; it is not a guarantee across instances.
 */
export function createLimiter(maxAttempts: number, windowMs: number) {
  const attempts = new Map<string, number[]>();

  return {
    /** Records an attempt and says whether this caller is now over the limit. */
    isLimited(key: string): boolean {
      const now = Date.now();
      const recent = (attempts.get(key) ?? []).filter((time) => now - time < windowMs);
      recent.push(now);
      attempts.set(key, recent);

      // Forget idle callers so the map cannot grow without bound.
      if (attempts.size > 5000) {
        for (const [other, times] of attempts) if (times.every((time) => now - time >= windowMs)) attempts.delete(other);
      }
      return recent.length > maxAttempts;
    },
  };
}

const TEN_MINUTES = 10 * 60 * 1000;

/**
 * The key for one visitor on one customer's page. Each limiter below counts
 * on its own, and each customer's page counts on its own, so a busy page
 * never shuts a visitor out of another one.
 */
export const visitorKey = (accountId: string, address: string): string => `${accountId}|${address}`;

/** Ten bookings or orders from one address in ten minutes is more than any family needs. */
export const bookingLimiter = createLimiter(10, TEN_MINUTES);

/** Looking up a subscription or a child by mobile. Enough for a household, too few to try numbers one by one. */
export const lookupLimiter = createLimiter(10, TEN_MINUTES);

/**
 * Checking in at a gym. Every member at the door shares the gym's address
 * (its Wi-Fi, or the tablet at reception), so the count that matters is per
 * mobile. The count per address only stops a script, and is set far above
 * what a full gym produces.
 */
export const checkInLimiter = createLimiter(5, TEN_MINUTES);
export const checkInDoorLimiter = createLimiter(300, TEN_MINUTES);

/** Slows down password guessing. */
export const signInLimiter = createLimiter(8, 10 * 60 * 1000);

/** A person trying the product needs one demo, perhaps two. This stops a script from making hundreds. */
export const demoLimiter = createLimiter(4, 60 * 60 * 1000);
