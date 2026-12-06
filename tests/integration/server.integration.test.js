const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const net = require('node:net');
const path = require('node:path');
const { once } = require('node:events');

const serverPath = path.resolve(__dirname, '../../server.js');

let serverProcess;
let baseUrl;
let serverOutput = '';

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function getAvailablePort() {
  const temporaryServer = net.createServer();

  await new Promise((resolve, reject) => {
    temporaryServer.once('error', reject);
    temporaryServer.listen(0, '127.0.0.1', resolve);
  });

  const { port } = temporaryServer.address();

  await new Promise((resolve, reject) => {
    temporaryServer.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });

  return port;
}

async function waitForServer(url, child) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (child.exitCode !== null) {
      throw new Error(
        `Server exited before becoming ready.\n${serverOutput}`,
      );
    }

    try {
      const response = await fetch(`${url}/health`);

      if (response.status === 200) {
        return;
      }
    } catch {
      // The server may still be starting.
    }

    await delay(100);
  }

  throw new Error(
    `Server did not become ready within 6 seconds.\n${serverOutput}`,
  );
}

test.before(async () => {
  const port = await getAvailablePort();

  baseUrl = `http://127.0.0.1:${port}`;

  serverProcess = spawn(process.execPath, [serverPath], {
    cwd: path.resolve(__dirname, '../..'),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: String(port),
      TRUST_PROXY: '1',

      // Test-only configuration. Never use production credentials here.
      STRIPE_SECRET_KEY: 'sk_test_integration_placeholder',
      JWT_SECRET: 'integration-test-secret',
      DATABASE_URL:
        'mysql://integration:integration@127.0.0.1:3306/integration_test',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  serverProcess.stdout.on('data', (chunk) => {
    serverOutput += chunk.toString();
  });

  serverProcess.stderr.on('data', (chunk) => {
    serverOutput += chunk.toString();
  });

  await waitForServer(baseUrl, serverProcess);
});

test.after(async () => {
  if (serverProcess && serverProcess.exitCode === null) {
    serverProcess.kill('SIGTERM');
    await once(serverProcess, 'exit');
  }
});

test('GET /health returns the server health status', async () => {
  const response = await fetch(`${baseUrl}/health`);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    status: 'OK',
    message: 'Server is running',
  });
});

test('GET /api returns the API welcome message', async () => {
  const response = await fetch(`${baseUrl}/api`);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    message: 'Welcome to OpenTrace API',
  });
});

test('responses include expected Helmet security headers', async () => {
  const response = await fetch(`${baseUrl}/health`);

  assert.equal(response.status, 200);
  assert.equal(
    response.headers.get('x-content-type-options'),
    'nosniff',
  );
  assert.equal(
    response.headers.get('x-frame-options'),
    'SAMEORIGIN',
  );
  assert.ok(
    response.headers.get('content-security-policy'),
    'Expected Content-Security-Policy header',
  );
});

test('CORS middleware handles preflight requests', async () => {
  const response = await fetch(`${baseUrl}/api`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://integration.example',
      'Access-Control-Request-Method': 'GET',
    },
  });

  assert.equal(response.status, 204);
  assert.equal(
    response.headers.get('access-control-allow-origin'),
    '*',
  );
});

test('unknown paths return the application 404 response', async () => {
  const response = await fetch(
    `${baseUrl}/api/__integration_unknown_route__`,
  );

  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), {
    error: 'Route not found',
  });
});

test('malformed JSON reaches the global error handler', async () => {
  const response = await fetch(
    `${baseUrl}/api/__integration_malformed_json__`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: '{"invalid":',
    },
  );

  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), {
    error: 'Something went wrong!',
  });
});

test('Stripe webhook without a body returns a controlled 400 response', async () => {
  const response = await fetch(
    `${baseUrl}/api/payments/webhooks/stripe`,
    {
      method: 'POST',
    },
  );

  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), {
    error: 'No request body received',
  });
});

test('Stripe webhook receives the raw payload before signature verification', async () => {
  const response = await fetch(
    `${baseUrl}/api/payments/webhooks/stripe`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ type: 'integration.test' }),
    },
  );

  const body = await response.json();

  assert.equal(response.status, 400);

  // A payload reached Stripe signature verification. If rawBody were missing,
  // the controller would instead return "No request body received".
  assert.match(body.error, /signature/i);
  assert.notEqual(body.error, 'No request body received');
});

test('API rate limiter rejects requests after the configured limit', async () => {
  const testClientIp = '198.51.100.42';
  let rateLimitResponse;

  for (let attempt = 0; attempt < 101; attempt += 1) {
    const response = await fetch(`${baseUrl}/api`, {
      headers: {
        'X-Forwarded-For': testClientIp,
      },
    });

    if (response.status === 429) {
      rateLimitResponse = response;
      break;
    }
  }

  assert.ok(
    rateLimitResponse,
    'Expected the API rate limiter to return HTTP 429',
  );

  const body = await rateLimitResponse.text();

  assert.equal(
    body,
    'Too many requests from this IP, please try again later.',
  );
});
