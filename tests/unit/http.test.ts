import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AppError, toErrorResponse } from '@/server/http/errors';
import { MAX_BODY_BYTES, assertSameOrigin, clientKey, readJson } from '@/server/http/request';
import { RATE_LIMITS, checkRateLimit, resetRateLimits } from '@/server/http/rate-limit';
import { getConfig, providerReadiness, resetConfigCache } from '@/server/config';

const schema = z.object({ name: z.string().min(1).max(10), count: z.number().int() });

function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request('http://localhost:3000/api/test', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('same-origin guard', () => {
  it('allows a same-origin mutation and blocks a cross-site one', () => {
    expect(() => assertSameOrigin(post({ name: 'ok', count: 1 }))).not.toThrow();
    expect(() => assertSameOrigin(post({ name: 'ok', count: 1 }, { origin: 'https://evil.example' }))).toThrow(
      /errors\.http\.origin/,
    );
  });

  it('falls back to the referer when no origin header is present', () => {
    const headers = new Headers({ 'content-type': 'application/json', referer: 'https://evil.example/page' });
    const request = new Request('http://localhost:3000/api/test', { method: 'POST', headers, body: '{}' });
    expect(() => assertSameOrigin(request)).toThrow(/errors\.http\.origin/);
  });

  it('allows the proxied host a deployment actually serves, but not a forged origin on it', () => {
    const proxied = (origin: string) =>
      new Request('http://localhost:3000/api/test', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin,
          'x-forwarded-host': 'dineloop-abc123.vercel.app',
          'x-forwarded-proto': 'https',
        },
        body: '{}',
      });

    expect(() => assertSameOrigin(proxied('https://dineloop-abc123.vercel.app'))).not.toThrow();
    expect(() => assertSameOrigin(proxied('https://evil.example'))).toThrow(/errors\.http\.origin/);
  });

  it('never blocks a read', () => {
    const request = new Request('http://localhost:3000/api/test', {
      method: 'GET',
      headers: { origin: 'https://evil.example' },
    });
    expect(() => assertSameOrigin(request)).not.toThrow();
  });
});

describe('body reading', () => {
  it('parses and validates a well-formed body', async () => {
    await expect(readJson(post({ name: 'mary', count: 2 }), schema)).resolves.toEqual({ name: 'mary', count: 2 });
  });

  it('rejects malformed JSON with a 400, not a crash', async () => {
    await expect(readJson(post('{not json'), schema)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('rejects a body that fails validation and names only the fields', async () => {
    const error = (await readJson(post({ name: '', count: 'nope' }), schema).catch((caught) => caught)) as AppError;

    expect(error.code).toBe('UNPROCESSABLE');
    const fields = error.details?.fields as Record<string, string>;
    expect(Object.keys(fields).sort()).toEqual(['count', 'name']);
    // The submitted values must not be echoed back.
    expect(JSON.stringify(error.details)).not.toContain('nope');
  });

  it('rejects an oversized body by declared length and by actual length', async () => {
    const oversized = { name: 'x', count: 1, filler: 'y'.repeat(MAX_BODY_BYTES) };
    await expect(readJson(post(oversized), schema)).rejects.toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });

    const lying = new Request('http://localhost:3000/api/test', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': '10' },
      body: JSON.stringify(oversized),
    });
    await expect(readJson(lying, schema)).rejects.toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
  });

  it('treats an empty body as an empty object so validation reports the real problem', async () => {
    await expect(readJson(post(''), schema)).rejects.toMatchObject({ code: 'UNPROCESSABLE' });
  });
});

describe('error responses', () => {
  it('returns the code and public message for a known error', async () => {
    const response = await toErrorResponse(new AppError('NOT_FOUND', 'errors.order.notFound'));
    expect(response.status).toBe(404);
    // The key travels with the rendered message, so a client can word it in
    // the reader's language without parsing the English sentence.
    await expect(response.json()).resolves.toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'That order was not found.',
        messageKey: 'errors.order.notFound',
      },
    });
  });

  it('renders a known error in the requested locale', async () => {
    const response = await toErrorResponse(new AppError('NOT_FOUND', 'errors.order.notFound'), 'ar');
    const body = (await response.json()) as { error: { message: string; messageKey: string } };

    expect(body.error.messageKey).toBe('errors.order.notFound');
    expect(body.error.message).toBe('لم يتم العثور على هذا الطلب.');
  });

  it('interpolates error parameters', async () => {
    const response = await toErrorResponse(
      new AppError('BAD_REQUEST', 'errors.order.maxQuantity', { params: { max: 10 } }),
    );
    const body = (await response.json()) as { error: { message: string } };

    expect(body.error.message).toContain('10');
  });

  it('never leaks an internal message or stack', async () => {
    const response = await toErrorResponse(
      new Error('connect ECONNREFUSED /tmp/secret.sock: password=hunter2'),
    );
    expect(response.status).toBe(500);

    const body = await response.json();
    const serialised = JSON.stringify(body);
    expect(serialised).not.toContain('hunter2');
    expect(serialised).not.toContain('ECONNREFUSED');
    expect(body).toEqual({
      error: {
        code: 'INTERNAL',
        message: 'Something went wrong. Please try again.',
        messageKey: 'errors.INTERNAL',
      },
    });
  });
});

describe('rate limiting', () => {
  beforeEach(() => resetRateLimits());

  it('allows up to the limit then refuses', () => {
    const limit = RATE_LIMITS.guestJoin;
    for (let attempt = 0; attempt < limit.limit; attempt += 1) {
      expect(() => checkRateLimit('guestJoin', 'ip-1', limit, 1000)).not.toThrow();
    }
    expect(() => checkRateLimit('guestJoin', 'ip-1', limit, 1000)).toThrow(/errors\.http\.rateLimited/);
  });

  it('counts each client separately and resets after the window', () => {
    const limit = RATE_LIMITS.guestJoin;
    for (let attempt = 0; attempt < limit.limit; attempt += 1) {
      checkRateLimit('guestJoin', 'ip-1', limit, 1000);
    }
    expect(() => checkRateLimit('guestJoin', 'ip-2', limit, 1000)).not.toThrow();
    expect(() => checkRateLimit('guestJoin', 'ip-1', limit, 1000 + limit.windowMs)).not.toThrow();
  });

  it('keeps buckets independent', () => {
    const limit = RATE_LIMITS.staffLogin;
    for (let attempt = 0; attempt < limit.limit; attempt += 1) {
      checkRateLimit('staffLogin', 'ip-1', limit, 1000);
    }
    expect(() => checkRateLimit('feedback', 'ip-1', RATE_LIMITS.feedback, 1000)).not.toThrow();
  });

  it('derives a client key without trusting a single spoofed header blindly', () => {
    expect(clientKey(post({}, { 'x-forwarded-for': '203.0.113.5, 10.0.0.1' }))).toBe('203.0.113.5');
    expect(clientKey(post({}))).toBe('local');
  });
});

describe('configuration', () => {
  it('reports providers as not configured when no credentials are present', () => {
    expect(providerReadiness(getConfig())).toEqual({
      gemini: 'NOT_CONFIGURED',
      resend: 'NOT_CONFIGURED',
      sheets: 'NOT_CONFIGURED',
    });
  });

  it('requires every Resend value before reporting it configured', () => {
    const original = { ...process.env };
    try {
      process.env.RESEND_API_KEY = 're_test_key';
      resetConfigCache();
      expect(providerReadiness(getConfig()).resend).toBe('NOT_CONFIGURED');

      process.env.RESEND_SENDER_EMAIL = 'sender@example.com';
      process.env.RESEND_SEGMENT_ID = '78261eea-8f8b-4381-83c6-79fa7120f1cf';
      process.env.LIVE_TEST_EMAIL = 'tester@example.com';
      resetConfigCache();
      expect(providerReadiness(getConfig()).resend).toBe('CONFIGURED');
    } finally {
      process.env = original;
      resetConfigCache();
    }
  });

  it('never allows live sending in demo mode', () => {
    const original = { ...process.env };
    try {
      process.env.LIVE_SENDING_ENABLED = 'true';
      process.env.DEMO_MODE = 'demo';
      resetConfigCache();
      expect(getConfig().liveSendingAllowed).toBe(false);

      process.env.DEMO_MODE = 'live';
      resetConfigCache();
      expect(getConfig().liveSendingAllowed).toBe(true);
    } finally {
      process.env = original;
      resetConfigCache();
    }
  });

  it('fails with the names of invalid variables and never their values', () => {
    const original = { ...process.env };
    try {
      process.env.SESSION_SECRET = 'too-short';
      process.env.APP_BASE_URL = 'not-a-url';
      resetConfigCache();

      const error = (() => {
        try {
          getConfig();
          return null;
        } catch (caught) {
          return caught as Error;
        }
      })();

      expect(error?.message).toContain('SESSION_SECRET');
      expect(error?.message).toContain('APP_BASE_URL');
      expect(error?.message).not.toContain('too-short');
    } finally {
      process.env = original;
      resetConfigCache();
    }
  });
});
