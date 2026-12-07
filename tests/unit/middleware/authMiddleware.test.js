const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

let verifyTokenResult = { userId: 'user-1' };
let verifyTokenError = null;
let blacklistedTokens = new Set();
let prismaUser = {
  id: 'user-1',
  email: 'user@example.com',
  name: 'Test User',
  country: 'Kenya',
  termsAcceptedAt: new Date('2026-01-01T00:00:00.000Z'),
};
let findUniqueError = null;
let findUniqueCalls = [];

const tokenUtilsMock = {
  verifyToken(token) {
    if (verifyTokenError) {
      throw verifyTokenError;
    }

    tokenUtilsMock.verifyTokenCalls.push(token);

    if (!token) {
      return null;
    }

    return verifyTokenResult;
  },

  isTokenBlacklisted(token) {
    tokenUtilsMock.blacklistCheckCalls.push(token);
    return blacklistedTokens.has(token);
  },

  verifyTokenCalls: [],
  blacklistCheckCalls: [],
};

const prismaMock = {
  user: {
    async findUnique(args) {
      findUniqueCalls.push(args);

      if (findUniqueError) {
        throw findUniqueError;
      }

      return prismaUser;
    },
  },
};

const originalLoad = Module._load;

Module._load = function (request, parent, isMain) {
  if (parent?.filename?.endsWith('/src/middleware/authMiddleware.js')) {
    if (request === '../utils/tokenUtils') return tokenUtilsMock;
    if (request === '../utils/prismaClient') return prismaMock;
  }

  return originalLoad.call(this, request, parent, isMain);
};

const auth = require('../../../src/middleware/authMiddleware');

Module._load = originalLoad;

function resetMocks() {
  verifyTokenResult = { userId: 'user-1' };
  verifyTokenError = null;
  blacklistedTokens = new Set();

  prismaUser = {
    id: 'user-1',
    email: 'user@example.com',
    name: 'Test User',
    country: 'Kenya',
    termsAcceptedAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  findUniqueError = null;
  findUniqueCalls = [];

  tokenUtilsMock.verifyTokenCalls = [];
  tokenUtilsMock.blacklistCheckCalls = [];
}

test.beforeEach(resetMocks);

function makeRequest({
  method = 'GET',
  originalUrl = '/api/chats',
  authorization = 'Bearer valid-token',
  headers = {},
} = {}) {
  return {
    method,
    originalUrl,
    headers: {
      ...headers,
      ...(authorization === undefined ? {} : { authorization }),
    },
  };
}

function makeResponse() {
  return {
    statusCode: null,
    body: null,

    status(code) {
      this.statusCode = code;
      return this;
    },

    json(body) {
      this.body = body;
      return this;
    },
  };
}

async function invoke(requestOptions = {}) {
  const req = makeRequest(requestOptions);
  const res = makeResponse();
  let nextCalls = 0;

  await auth(req, res, () => {
    nextCalls += 1;
  });

  return { req, res, nextCalls };
}

async function withMutedConsoleError(callback) {
  const originalError = console.error;
  console.error = () => {};

  try {
    return await callback();
  } finally {
    console.error = originalError;
  }
}

// -----------------------------------------------------------------------------
// Export
// -----------------------------------------------------------------------------

test('exports an authentication middleware function', () => {
  assert.equal(typeof auth, 'function');
});

// -----------------------------------------------------------------------------
// Authorization header
// -----------------------------------------------------------------------------

test('returns 401 when the authorization header is missing', async () => {
  const { res, nextCalls } = await invoke({
    authorization: null,
  });

  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.body, { error: 'No token provided' });
  assert.equal(nextCalls, 0);
  assert.equal(tokenUtilsMock.blacklistCheckCalls.length, 0);
});

test('returns 401 when the authorization scheme is not Bearer', async () => {
  const { res, nextCalls } = await invoke({
    authorization: 'Basic some-token',
  });

  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.body, { error: 'No token provided' });
  assert.equal(nextCalls, 0);
  assert.equal(tokenUtilsMock.blacklistCheckCalls.length, 0);
});

test('returns 401 when the authorization header has an empty Bearer token', async () => {
  const { res, nextCalls } = await invoke({
    authorization: 'Bearer ',
  });

  // The middleware extracts the token after the space. An empty token is
  // passed to the blacklist and verification utilities.
  assert.equal(tokenUtilsMock.blacklistCheckCalls[0], '');
  assert.equal(tokenUtilsMock.verifyTokenCalls[0], '');
  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.body, { error: 'Invalid or expired token' });
  assert.equal(nextCalls, 0);
});

// -----------------------------------------------------------------------------
// Token validation
// -----------------------------------------------------------------------------

test('returns 401 when the token has been blacklisted', async () => {
  blacklistedTokens.add('valid-token');

  const { res, nextCalls } = await invoke();

  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.body, {
    error: 'Token has been invalidated. Please login again.',
  });
  assert.deepEqual(tokenUtilsMock.blacklistCheckCalls, ['valid-token']);
  assert.equal(tokenUtilsMock.verifyTokenCalls.length, 0);
  assert.equal(findUniqueCalls.length, 0);
  assert.equal(nextCalls, 0);
});

test('returns 401 when token verification returns null', async () => {
  verifyTokenResult = null;

  const { res, nextCalls } = await invoke();

  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.body, {
    error: 'Invalid or expired token',
  });
  assert.deepEqual(tokenUtilsMock.verifyTokenCalls, ['valid-token']);
  assert.equal(findUniqueCalls.length, 0);
  assert.equal(nextCalls, 0);
});

test('extracts and verifies the Bearer token', async () => {
  await invoke();

  assert.deepEqual(tokenUtilsMock.blacklistCheckCalls, ['valid-token']);
  assert.deepEqual(tokenUtilsMock.verifyTokenCalls, ['valid-token']);
});

// -----------------------------------------------------------------------------
// Database user lookup
// -----------------------------------------------------------------------------

test('returns 401 when the token belongs to a user who no longer exists', async () => {
  prismaUser = null;

  const { res, nextCalls } = await invoke();

  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.body, { error: 'User not found' });
  assert.equal(findUniqueCalls.length, 1);
  assert.deepEqual(findUniqueCalls[0], {
    where: { id: 'user-1' },
    select: {
      id: true,
      email: true,
      name: true,
      country: true,
      termsAcceptedAt: true,
      provider: true,
    },
  });
  assert.equal(nextCalls, 0);
});

// -----------------------------------------------------------------------------
// Country gate
// -----------------------------------------------------------------------------

test('blocks a user without a country from a protected route', async () => {
  prismaUser.country = null;

  const { res, nextCalls } = await invoke();

  assert.equal(res.statusCode, 403);
  assert.deepEqual(res.body, {
    error: 'A country is required before you can use the app',
    code: 'COUNTRY_REQUIRED',
  });
  assert.equal(nextCalls, 0);
});

const countryExemptRoutes = [
  {
    method: 'PATCH',
    path: '/api/users/country',
  },
  {
    method: 'GET',
    path: '/api/users/me',
  },
  {
    method: 'POST',
    path: '/api/auth/logout',
  },
];

for (const route of countryExemptRoutes) {
  test(`allows a user without a country to access ${route.method} ${route.path}`, async () => {
    prismaUser.country = null;

    const { req, res, nextCalls } = await invoke({
      method: route.method,
      originalUrl: route.path,
    });

    assert.equal(res.statusCode, null);
    assert.equal(nextCalls, 1);
    assert.deepEqual(req.user, prismaUser);
    assert.equal(req.token, 'valid-token');
  });
}

test('does not exempt a different HTTP method on a country-exempt path', async () => {
  prismaUser.country = null;

  const { res, nextCalls } = await invoke({
    method: 'POST',
    originalUrl: '/api/users/country',
  });

  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, 'COUNTRY_REQUIRED');
  assert.equal(nextCalls, 0);
});

test('matches country-exempt routes when the request contains a query string', async () => {
  prismaUser.country = null;

  const { res, nextCalls } = await invoke({
    method: 'GET',
    originalUrl: '/api/users/me?include=settings',
  });

  assert.equal(res.statusCode, null);
  assert.equal(nextCalls, 1);
});

test('matches country-exempt routes with a trailing slash', async () => {
  prismaUser.country = null;

  const { res, nextCalls } = await invoke({
    method: 'GET',
    originalUrl: '/api/users/me/',
  });

  assert.equal(res.statusCode, null);
  assert.equal(nextCalls, 1);
});

// -----------------------------------------------------------------------------
// Onboarding gate
// -----------------------------------------------------------------------------

test('blocks a user who has not accepted terms from a protected route', async () => {
  prismaUser.termsAcceptedAt = null;

  const { res, nextCalls } = await invoke();

  assert.equal(res.statusCode, 403);
  assert.deepEqual(res.body, {
    error: 'Please complete onboarding before you can use the app',
    code: 'ONBOARDING_REQUIRED',
  });
  assert.equal(nextCalls, 0);
});

const onboardingExemptRoutes = [
  ...countryExemptRoutes,
  {
    method: 'POST',
    path: '/api/users/onboarding',
  },
  {
    method: 'GET',
    path: '/api/users/settings',
  },
  {
    method: 'PUT',
    path: '/api/users/settings',
  },
  {
    method: 'DELETE',
    path: '/api/users/me',
  },
  {
    method: 'POST',
    path: '/api/subscriptions/select',
  },
  {
    method: 'GET',
    path: '/api/subscriptions/current',
  },
  {
    method: 'GET',
    path: '/api/subscriptions/is-active',
  },
  {
    method: 'POST',
    path: '/api/payments/create-intent',
  },
  {
    method: 'POST',
    path: '/api/payments/confirm',
  },
  {
    method: 'POST',
    path: '/api/payments/upgrade',
  },
];

for (const route of onboardingExemptRoutes) {
  test(`allows a user who has not completed onboarding to access ${route.method} ${route.path}`, async () => {
    prismaUser.termsAcceptedAt = null;

    const { req, res, nextCalls } = await invoke({
      method: route.method,
      originalUrl: route.path,
    });

    assert.equal(res.statusCode, null);
    assert.equal(nextCalls, 1);
    assert.deepEqual(req.user, prismaUser);
    assert.equal(req.token, 'valid-token');
  });
}

test('does not exempt a different HTTP method on an onboarding-exempt path', async () => {
  prismaUser.termsAcceptedAt = null;

  const { res, nextCalls } = await invoke({
    method: 'GET',
    originalUrl: '/api/users/onboarding',
  });

  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, 'ONBOARDING_REQUIRED');
  assert.equal(nextCalls, 0);
});

test('does not exempt an unlisted onboarding path', async () => {
  prismaUser.termsAcceptedAt = null;

  const { res, nextCalls } = await invoke({
    method: 'POST',
    originalUrl: '/api/payments/cancel',
  });

  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, 'ONBOARDING_REQUIRED');
  assert.equal(nextCalls, 0);
});

test('matches onboarding-exempt routes with a query string', async () => {
  prismaUser.termsAcceptedAt = null;

  const { res, nextCalls } = await invoke({
    method: 'GET',
    originalUrl: '/api/subscriptions/current?currency=KES',
  });

  assert.equal(res.statusCode, null);
  assert.equal(nextCalls, 1);
});

test('matches onboarding-exempt routes with a trailing slash', async () => {
  prismaUser.termsAcceptedAt = null;

  const { res, nextCalls } = await invoke({
    method: 'POST',
    originalUrl: '/api/users/onboarding/',
  });

  assert.equal(res.statusCode, null);
  assert.equal(nextCalls, 1);
});

test('applies the country gate before the onboarding gate', async () => {
  prismaUser.country = null;
  prismaUser.termsAcceptedAt = null;

  const { res, nextCalls } = await invoke({
    method: 'POST',
    originalUrl: '/api/users/onboarding',
  });

  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, 'COUNTRY_REQUIRED');
  assert.equal(nextCalls, 0);
});

test('allows a user with a country but without completed onboarding on an exempt route', async () => {
  prismaUser.termsAcceptedAt = null;

  const { res, nextCalls } = await invoke({
    method: 'POST',
    originalUrl: '/api/subscriptions/select',
  });

  assert.equal(res.statusCode, null);
  assert.equal(nextCalls, 1);
});

// -----------------------------------------------------------------------------
// Successful authentication
// -----------------------------------------------------------------------------

test('attaches the database user and token to the request before calling next', async () => {
  const { req, res, nextCalls } = await invoke();

  assert.equal(res.statusCode, null);
  assert.equal(res.body, null);
  assert.equal(nextCalls, 1);
  assert.deepEqual(req.user, prismaUser);
  assert.equal(req.token, 'valid-token');
});

test('allows a user who has both a country and completed onboarding', async () => {
  const { res, nextCalls } = await invoke({
    method: 'POST',
    originalUrl: '/api/chats',
  });

  assert.equal(res.statusCode, null);
  assert.equal(nextCalls, 1);
});

// -----------------------------------------------------------------------------
// Unexpected errors
// -----------------------------------------------------------------------------

test('returns 500 when token verification throws an unexpected error', async () => {
  verifyTokenError = new Error('Token utility failed');

  const { res, nextCalls } = await withMutedConsoleError(() => invoke());

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: 'Authentication failed' });
  assert.equal(nextCalls, 0);
  assert.equal(findUniqueCalls.length, 0);
});

test('returns 500 when the database user lookup throws an error', async () => {
  findUniqueError = new Error('Database unavailable');

  const { res, nextCalls } = await withMutedConsoleError(() => invoke());

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: 'Authentication failed' });
  assert.equal(nextCalls, 0);
});

test('logs unexpected authentication errors', async () => {
  findUniqueError = new Error('Database unavailable');

  const originalError = console.error;
  const loggedArguments = [];

  console.error = (...args) => {
    loggedArguments.push(args);
  };

  try {
    const { res } = await invoke();

    assert.equal(res.statusCode, 500);
    assert.equal(loggedArguments.length, 1);
    assert.equal(loggedArguments[0][0], 'Auth middleware error:');
    assert.equal(loggedArguments[0][1].message, 'Database unavailable');
  } finally {
    console.error = originalError;
  }
});
