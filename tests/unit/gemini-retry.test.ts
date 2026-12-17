import { describe, expect, it } from 'vitest';
import { GEMINI_RETRY_BACKOFF_MS, GeminiError, isTransient } from '@/server/agent/gemini';

/**
 * Retry policy for the live adapter.
 *
 * The free tier returns 503 "experiencing high demand" often enough that a
 * single attempt makes the feature look broken — the same model was observed
 * answering in 2.8s, then 503ing, then answering again, inside one hour.
 *
 * These exercise the classification directly rather than through the SDK: the
 * network guard in setup-env.ts blocks any real call, which is the point.
 */

describe('transient classification', () => {
  it('retries the overload the free tier actually returns', () => {
    const real = new Error(
      '{"error":{"code":503,"message":"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.","status":"UNAVAILABLE"}}',
    );

    expect(isTransient(real)).toBe(true);
  });

  it('retries gateway errors and a timed-out attempt', () => {
    expect(isTransient(new Error('502 Bad Gateway'))).toBe(true);
    expect(isTransient(new Error('504 Gateway Timeout'))).toBe(true);
    expect(isTransient(new GeminiError('TIMEOUT', 'No response within 15000ms'))).toBe(true);
  });

  it('does not retry a quota refusal', () => {
    // Retrying cannot create quota, and hammering a rate limiter is the wrong
    // response to being rate limited.
    expect(
      isTransient(new Error('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED","message":"Quota exceeded"}}')),
    ).toBe(false);
  });

  it('does not retry a bug', () => {
    // A wrong model id or a broken contract is a real answer about the
    // system's state, and masking it behind retries would hide it.
    expect(isTransient(new Error('{"error":{"code":404,"status":"NOT_FOUND"}}'))).toBe(false);
    expect(isTransient(new GeminiError('INVALID_RESPONSE', 'Model response was not valid JSON.'))).toBe(false);
    expect(isTransient(new GeminiError('PROVIDER_ERROR', 'API key not valid'))).toBe(false);
  });
});

describe('backoff shape', () => {
  it('is bounded, so a stalled provider cannot hang a run indefinitely', () => {
    const total = GEMINI_RETRY_BACKOFF_MS.reduce((sum, ms) => sum + ms, 0);

    expect(GEMINI_RETRY_BACKOFF_MS.length).toBeGreaterThanOrEqual(1);
    expect(GEMINI_RETRY_BACKOFF_MS.length).toBeLessThanOrEqual(3);
    expect(total).toBeLessThan(5_000);
    // Increasing, so a busy provider gets more room on each successive try.
    for (let i = 1; i < GEMINI_RETRY_BACKOFF_MS.length; i += 1) {
      expect(GEMINI_RETRY_BACKOFF_MS[i]!).toBeGreaterThan(GEMINI_RETRY_BACKOFF_MS[i - 1]!);
    }
  });
});

describe('the adapter still cannot be reached from a test', () => {
  it('is blocked by the network guard even with a key present', async () => {
    const { geminiDecisionProvider } = await import('@/server/agent/gemini');

    const provider = geminiDecisionProvider({ apiKey: 'test-key', model: 'gemini-3.1-flash-lite' });

    await expect(
      provider.decide({
        snapshot: {
          ref: 'guest_test',
          completedVisits: 1,
          daysSinceLastVisit: 12,
          rewardType: 'FREE_ITEM',
          rewardDaysToExpiry: 2,
          favouriteItem: 'Tagliatelle',
          ratingBand: 'HIGH',
          openCase: false,
          contactsLast30Days: 0,
          eligibleActions: ['REMIND_REWARD'],
        },
        offerTerms: 'Complimentary bruschetta.',
        restaurantName: 'Test Casa',
        locale: 'en',
      }),
    ).rejects.toThrow(/Blocked a network call/);
  });
});
