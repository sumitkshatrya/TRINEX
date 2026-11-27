import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

process.env.RATE_LIMIT_MAX_REQUESTS = '200000';
process.env.NODE_ENV = 'test';

interface LoadTestConfig {
  name: string;
  url: string;
  method: 'GET' | 'POST';
  body?: any;
  concurrency: number;
  totalRequests: number;
}

interface LoadTestResult {
  name: string;
  concurrency: number;
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  durationMs: number;
  requestsPerSecond: number;
  avgLatencyMs: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  p99LatencyMs: number;
  minLatencyMs: number;
  maxLatencyMs: number;
  errorRatePercent: number;
}

const httpAgent = new http.Agent({
  keepAlive: true,
  maxSockets: 1500,
  maxFreeSockets: 500,
  timeout: 15000
});

function executeRequest(
  config: LoadTestConfig,
  retries = 2
): Promise<{ success: boolean; latencyMs: number; statusCode?: number; error?: string }> {
  return new Promise((resolve) => {
    const start = performance.now();
    const urlObj = new URL(config.url);
    const postData = config.body ? JSON.stringify(config.body) : null;

    const req = http.request(
      {
        hostname: urlObj.hostname,
        port: urlObj.port || 80,
        path: urlObj.pathname + urlObj.search,
        method: config.method,
        agent: httpAgent,
        headers: {
          'Content-Type': 'application/json',
          ...(postData ? { 'Content-Length': Buffer.byteLength(postData) } : {}),
          'X-Load-Test': '1000-User-Benchmark',
          Connection: 'keep-alive'
        },
        timeout: 10000
      },
      (res) => {
        let body = '';
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          const latencyMs = Math.round((performance.now() - start) * 100) / 100;
          const success = res.statusCode !== undefined && res.statusCode >= 200 && res.statusCode < 400;
          resolve({
            success,
            latencyMs,
            statusCode: res.statusCode,
            error: success ? undefined : `HTTP ${res.statusCode}: ${body.slice(0, 100)}`
          });
        });
      }
    );

    req.on('error', async (err: any) => {
      if ((err?.code === 'ECONNREFUSED' || err?.code === 'ECONNRESET') && retries > 0) {
        await new Promise((r) => setTimeout(r, 15 + Math.random() * 20));
        const retryResult = await executeRequest(config, retries - 1);
        resolve(retryResult);
        return;
      }
      const latencyMs = Math.round((performance.now() - start) * 100) / 100;
      resolve({ success: false, latencyMs, error: err?.code || err?.message });
    });

    req.on('timeout', () => {
      req.destroy();
      const latencyMs = Math.round((performance.now() - start) * 100) / 100;
      resolve({ success: false, latencyMs, error: 'ETIMEDOUT' });
    });

    if (postData) {
      req.write(postData);
    }
    req.end();
  });
}

export async function runScenario(config: LoadTestConfig): Promise<LoadTestResult> {
  console.log(`[LoadTest] Starting: ${config.name} (${config.totalRequests} reqs @ concurrency: ${config.concurrency})...`);
  const latencies: number[] = [];
  let successful = 0;
  let failed = 0;

  const startTime = performance.now();
  let completed = 0;

  // Worker pool for concurrency control
  let activeIndex = 0;
  const sampleErrors: string[] = [];
  async function worker() {
    while (activeIndex < config.totalRequests) {
      const current = activeIndex++;
      const res = await executeRequest(config);
      latencies.push(res.latencyMs);
      if (res.success) successful++;
      else {
        failed++;
        if (sampleErrors.length < 5 && res.error) {
          sampleErrors.push(res.error);
        }
      }
      completed++;
    }
  }

  const workers = Array.from({ length: Math.min(config.concurrency, config.totalRequests) }, () => worker());
  await Promise.all(workers);

  if (sampleErrors.length > 0) {
    console.log(`[LoadTest] Sample errors for ${config.name}:`, sampleErrors);
  }

  const durationMs = Math.round(performance.now() - startTime);
  latencies.sort((a, b) => a - b);

  const p50 = latencies[Math.floor(latencies.length * 0.5)] || 0;
  const p95 = latencies[Math.floor(latencies.length * 0.95)] || 0;
  const p99 = latencies[Math.floor(latencies.length * 0.99)] || 0;
  const avg = Math.round((latencies.reduce((sum, v) => sum + v, 0) / latencies.length) * 100) / 100;
  const rps = Math.round((completed / (durationMs / 1000)) * 100) / 100;

  return {
    name: config.name,
    concurrency: config.concurrency,
    totalRequests: config.totalRequests,
    successfulRequests: successful,
    failedRequests: failed,
    durationMs,
    requestsPerSecond: rps,
    avgLatencyMs: avg,
    p50LatencyMs: p50,
    p95LatencyMs: p95,
    p99LatencyMs: p99,
    minLatencyMs: latencies[0] || 0,
    maxLatencyMs: latencies[latencies.length - 1] || 0,
    errorRatePercent: Math.round((failed / config.totalRequests) * 10000) / 100
  };
}

async function main() {
  const baseUrl = process.env.API_URL || 'http://127.0.0.1:4000';
  let serverInstance: any = null;

  // Check if server is already running, otherwise launch in-process
  const isServerRunning = await new Promise<boolean>((resolve) => {
    const probe = http.get(`${baseUrl}/api/v1/health`, (res) => {
      resolve(res.statusCode === 200);
    });
    probe.on('error', () => resolve(false));
    probe.setTimeout(1500, () => {
      probe.destroy();
      resolve(false);
    });
  });

  if (!isServerRunning) {
    console.log(`[LoadTest] API not running at ${baseUrl}. Starting API server in-process for benchmark...`);
    const { server } = await import('../apps/api/src/index.js');
    await new Promise<void>((resolve) => {
      serverInstance = server.listen(4000, 2048, () => {
        console.log(`[LoadTest] In-process API server listening on http://127.0.0.1:4000`);
        resolve();
      });
    });
    // Brief warmup pause
    await new Promise((r) => setTimeout(r, 1000));
  }

  console.log(`========================================================================`);
  console.log(`  TRINEX AI — Extreme Scalability & 1,000+ Concurrent User Benchmark`);
  console.log(`  Target: ${baseUrl}`);
  console.log(`========================================================================\n`);

  const results: LoadTestResult[] = [];

  try {
    // Tier 1: 100 Concurrent Users
    results.push(
      await runScenario({
        name: 'Tier 1 — 100 Concurrent Virtual Users (Health Probe)',
        url: `${baseUrl}/api/v1/health`,
        method: 'GET',
        concurrency: 100,
        totalRequests: 500
      })
    );

    // Tier 2: 250 Concurrent Users
    results.push(
      await runScenario({
        name: 'Tier 2 — 250 Concurrent Virtual Users (Tools Listing)',
        url: `${baseUrl}/api/v1/tools`,
        method: 'GET',
        concurrency: 250,
        totalRequests: 1000
      })
    );

    // Tier 3: 500 Concurrent Users
    results.push(
      await runScenario({
        name: 'Tier 3 — 500 Concurrent Virtual Users (Missions History & Context)',
        url: `${baseUrl}/api/v1/missions`,
        method: 'GET',
        concurrency: 500,
        totalRequests: 1500
      })
    );

    // Tier 4: 1,000 Concurrent Users (Extreme Concurrency Benchmark)
    results.push(
      await runScenario({
        name: 'Tier 4 — 1,000 Concurrent Virtual Users (Peak Concurrency)',
        url: `${baseUrl}/api/v1/health`,
        method: 'GET',
        concurrency: 1000,
        totalRequests: 2000
      })
    );

    // Tier 5: Concurrent Write Operations (Mission Creation & Planning)
    results.push(
      await runScenario({
        name: 'Tier 5 — Concurrent State Writes (Missions POST)',
        url: `${baseUrl}/api/v1/missions`,
        method: 'POST',
        body: { prompt: 'Trinex health check load simulation', autoStart: false },
        concurrency: 100,
        totalRequests: 300
      })
    );

    console.log(`\n========================================================================`);
    console.log(`  BENCHMARK SUMMARY RESULTS TABLE`);
    console.log(`========================================================================`);
    console.table(
      results.map((r) => ({
        Scenario: r.name,
        Users: r.concurrency,
        TotalReqs: r.totalRequests,
        RPS: r.requestsPerSecond,
        'Avg(ms)': r.avgLatencyMs,
        'P50(ms)': r.p50LatencyMs,
        'P95(ms)': r.p95LatencyMs,
        'P99(ms)': r.p99LatencyMs,
        'Error%': `${r.errorRatePercent}%`
      }))
    );

    // Persist raw metrics to docs/load-test-metrics.json
    const docsDir = path.resolve(process.cwd(), 'docs');
    if (!fs.existsSync(docsDir)) {
      fs.mkdirSync(docsDir, { recursive: true });
    }
    fs.writeFileSync(
      path.join(docsDir, 'load-test-metrics.json'),
      JSON.stringify({ timestamp: new Date().toISOString(), results }, null, 2)
    );
    console.log(`[LoadTest] Detailed benchmark telemetry saved to docs/load-test-metrics.json`);
  } finally {
    if (serverInstance) {
      console.log(`[LoadTest] Closing in-process test server...`);
      await new Promise<void>((resolve) => serverInstance.close(() => resolve()));
    }
  }

  return results;
}

if (process.argv[1]?.includes('load-test')) {
  main()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Load test fatal error:', err);
      process.exit(1);
    });
}
