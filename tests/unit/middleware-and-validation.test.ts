import { test, describe } from 'node:test';
import assert from 'node:assert';
import { z } from 'zod';
import { validateBody, validateQuery } from '../../apps/api/src/middleware/validation.js';
import { createRateLimiter } from '../../apps/api/src/middleware/rate-limiter.js';

describe('Enterprise Middleware & Route Validation Tests', () => {
  const DummySchema = z.object({
    name: z.string().min(2, 'Name must be at least 2 characters'),
    age: z.number().positive('Age must be a positive number')
  });

  test('validateBody should allow valid payload and proceed to next()', () => {
    const middleware = validateBody(DummySchema);
    let calledNext = false;

    const req = {
      body: { name: 'Trinex', age: 25 },
      id: 'req_test_123'
    } as any;

    const res = {
      status: () => res,
      json: () => res
    } as any;

    middleware(req, res, () => {
      calledNext = true;
    });

    assert.strictEqual(calledNext, true);
    assert.strictEqual(req.body.name, 'Trinex');
    assert.strictEqual(req.body.age, 25);
  });

  test('validateBody should reject invalid payload with structured 400 error', () => {
    const middleware = validateBody(DummySchema);
    let responseStatus = 0;
    let responseData: any = null;

    const req = {
      body: { name: 'A', age: -5 },
      id: 'req_test_err'
    } as any;

    const res = {
      status: (code: number) => {
        responseStatus = code;
        return res;
      },
      json: (data: any) => {
        responseData = data;
        return res;
      }
    } as any;

    middleware(req, res, () => {
      assert.fail('Should not call next() on invalid payload');
    });

    assert.strictEqual(responseStatus, 400);
    assert.strictEqual(responseData.success, false);
    assert.ok(responseData.error.includes('Validation error'));
    assert.strictEqual(responseData.requestId, 'req_test_err');
    assert.ok(Array.isArray(responseData.validationIssues));
  });

  test('validateBody should reject non-object or null body', () => {
    const middleware = validateBody(DummySchema);
    let responseStatus = 0;
    let responseData: any = null;

    const req = {
      body: null,
      id: 'req_null_body'
    } as any;

    const res = {
      status: (code: number) => {
        responseStatus = code;
        return res;
      },
      json: (data: any) => {
        responseData = data;
        return res;
      }
    } as any;

    middleware(req, res, () => {
      assert.fail('Should not call next() on null body');
    });

    assert.strictEqual(responseStatus, 400);
    assert.strictEqual(responseData.success, false);
    assert.ok(responseData.error.includes('Request body must be a valid JSON object'));
  });

  test('rate limiter enforces limits in production even if x-load-test header is spoofed', () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const limiter = createRateLimiter({ windowMs: 60000, maxRequests: 1 });
      let status = 200;
      let nextCalls = 0;

      const makeReq = () =>
        ({
          path: '/api/v1/missions',
          headers: { 'x-load-test': '1000-User-Benchmark' },
          socket: { remoteAddress: '10.0.0.5' },
          id: 'req_rl'
        }) as any;

      const makeRes = () => {
        const res: any = {
          headersSent: false,
          setHeader: () => {},
          status: (code: number) => {
            status = code;
            return res;
          },
          json: () => res
        };
        return res;
      };

      limiter(makeReq(), makeRes(), () => {
        nextCalls += 1;
      });
      limiter(makeReq(), makeRes(), () => {
        nextCalls += 1;
      });

      assert.strictEqual(nextCalls, 1);
      assert.strictEqual(status, 429);
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });
});
