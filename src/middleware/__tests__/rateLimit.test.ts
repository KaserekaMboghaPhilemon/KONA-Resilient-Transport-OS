import {
  InMemorySlidingWindowStore,
  type SlidingWindowStore,
  rateLimit,
} from '../rateLimit';

function invoke(
  middleware: ReturnType<typeof rateLimit>,
  ip = '127.0.0.1',
) {
  const request = {
    authIdentity: undefined,
    headers: {},
    socket: { remoteAddress: ip },
  };
  const response = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: undefined as unknown,
    setHeader(name: string, value: string) {
      this.headers[name.toLowerCase()] = value;
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: unknown) {
      this.body = body;
      return this;
    },
  };
  let nextCalled = false;
  const promise = middleware(request as never, response as never, () => {
    nextCalled = true;
  });
  return Promise.resolve(promise).then(() => ({ response, nextCalled }));
}

describe('Redis-backed sliding-window rate limiter', () => {
  it('allows requests and returns 429 with Retry-After on breach', async () => {
    let now = 1_000;
    const store: SlidingWindowStore = new InMemorySlidingWindowStore();
    const middleware = rateLimit({
      limit: 2,
      windowSeconds: 60,
      namespace: 'sms',
      store,
      now: () => now,
      testMode: true,
    });

    await expect(invoke(middleware)).resolves.toMatchObject({ nextCalled: true });
    await expect(invoke(middleware)).resolves.toMatchObject({ nextCalled: true });
    const breached = await invoke(middleware);

    expect(breached.nextCalled).toBe(false);
    expect(breached.response.statusCode).toBe(429);
    expect(breached.response.headers['retry-after']).toBe('60');
  });

  it('returns 503 instead of failing open when no store is available in production', async () => {
    const original = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    const middleware = rateLimit({
      limit: 10,
      windowSeconds: 60,
      namespace: 'sync',
    });

    const result = await invoke(middleware);
    expect(result.response.statusCode).toBe(503);
    expect(result.nextCalled).toBe(false);

    if (original === undefined) {
      Reflect.deleteProperty(process.env, 'NODE_ENV');
    } else {
      process.env.NODE_ENV = original;
    }
  });

  it('uses bounded fake-store decisions without live Redis', async () => {
    const store: SlidingWindowStore = {
      async consume() {
        return { allowed: false, retryAfterSeconds: 7, count: 11 };
      },
    };
    const middleware = rateLimit({
      limit: 10,
      windowSeconds: 60,
      namespace: 'telemetry',
      store,
      testMode: true,
    });

    const result = await invoke(middleware);
    expect(result.response.statusCode).toBe(429);
    expect(result.response.headers['retry-after']).toBe('7');
  });
});
