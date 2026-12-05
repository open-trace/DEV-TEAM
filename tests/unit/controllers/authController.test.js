const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const serviceMethods = [
  'registerUser',
  'loginUser',
  'verifyEmail',
  'confirmEmailChange',
  'resendVerificationEmail',
  'requestPasswordReset',
  'resetUserPassword',
  'socialLoginGoogle',
];

const serviceCalls = Object.fromEntries(serviceMethods.map((name) => [name, []]));
const serviceResults = Object.fromEntries(
  serviceMethods.map((name) => [name, { success: true }]),
);
const serviceErrors = Object.fromEntries(serviceMethods.map((name) => [name, null]));

let blacklistCalls = [];
let blacklistError = null;
let deviceCalls = [];
let deviceError = null;

const authServiceMock = Object.fromEntries(
  serviceMethods.map((name) => [
    name,
    async (...args) => {
      serviceCalls[name].push(args);

      if (serviceErrors[name]) {
        throw serviceErrors[name];
      }

      return serviceResults[name];
    },
  ]),
);

const tokenUtilsMock = {
  blacklistToken: (token) => {
    blacklistCalls.push(token);

    if (blacklistError) {
      throw blacklistError;
    }
  },
};

const deviceServiceMock = {
  recordLoginDevice: async (payload) => {
    deviceCalls.push(payload);

    if (deviceError) {
      throw deviceError;
    }
  },
};

const originalLoad = Module._load;

Module._load = function (request, parent, isMain) {
  if (parent?.filename?.endsWith('/src/controllers/authController.js')) {
    if (request === '../services/authService') return authServiceMock;
    if (request === '../utils/tokenUtils') return tokenUtilsMock;
    if (request === '../services/deviceService') return deviceServiceMock;
  }

  return originalLoad.call(this, request, parent, isMain);
};

const authController = require('../../../src/controllers/authController');

Module._load = originalLoad;

function resetMocks() {
  for (const name of serviceMethods) {
    serviceCalls[name] = [];
    serviceResults[name] = { success: true };
    serviceErrors[name] = null;
  }

  blacklistCalls = [];
  blacklistError = null;
  deviceCalls = [];
  deviceError = null;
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

function makeRequest({ body = {}, query = {}, token, headers = {} } = {}) {
  return {
    body,
    query,
    token,
    headers,
    ip: '192.0.2.10',
  };
}

async function invoke(handler, request = {}) {
  const req = makeRequest(request);
  const res = makeResponse();

  await handler(req, res);

  return { req, res };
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

test.beforeEach(resetMocks);

// -----------------------------------------------------------------------------
// Exported handlers
// -----------------------------------------------------------------------------

test('exports all expected authentication controller handlers', () => {
  assert.deepEqual(Object.keys(authController), [
    'signup',
    'login',
    'googleSignIn',
    'logout',
    'verifyEmailAddress',
    'verifyEmailChange',
    'resendVerification',
    'forgotPassword',
    'resetPassword',
  ]);

  for (const handler of Object.values(authController)) {
    assert.equal(typeof handler, 'function');
  }
});

// -----------------------------------------------------------------------------
// Signup
// -----------------------------------------------------------------------------

test('signup returns 400 when email is missing', async () => {
  const { res } = await invoke(authController.signup, {
    body: { password: 'password123', country: 'Kenya' },
  });

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.success, false);
  assert.equal(serviceCalls.registerUser.length, 0);
});

test('signup returns 400 when password is missing', async () => {
  const { res } = await invoke(authController.signup, {
    body: { email: 'user@example.com', country: 'Kenya' },
  });

  assert.equal(res.statusCode, 400);
  assert.equal(serviceCalls.registerUser.length, 0);
});

test('signup returns 400 when country is missing', async () => {
  const { res } = await invoke(authController.signup, {
    body: { email: 'user@example.com', password: 'password123' },
  });

  assert.equal(res.statusCode, 400);
  assert.equal(serviceCalls.registerUser.length, 0);
});

test('signup passes registration fields to the service and returns 201 on success', async () => {
  const result = { success: true, user: { id: 'user-1' } };
  serviceResults.registerUser = result;

  const { res } = await invoke(authController.signup, {
    body: {
      email: 'user@example.com',
      password: 'password123',
      name: 'Test User',
      country: 'Kenya',
    },
  });

  assert.deepEqual(serviceCalls.registerUser, [[
    'user@example.com',
    'password123',
    'Test User',
    'Kenya',
  ]]);
  assert.equal(res.statusCode, 201);
  assert.equal(res.body, result);
});

test('signup returns 400 when registration service reports failure', async () => {
  const result = { success: false, message: 'Email already exists' };
  serviceResults.registerUser = result;

  const { res } = await invoke(authController.signup, {
    body: {
      email: 'user@example.com',
      password: 'password123',
      country: 'Kenya',
    },
  });

  assert.equal(res.statusCode, 400);
  assert.equal(res.body, result);
});

test('signup returns 500 when registration service throws', async () => {
  serviceErrors.registerUser = new Error('Database unavailable');

  const { res } = await withMutedConsoleError(() =>
    invoke(authController.signup, {
      body: {
        email: 'user@example.com',
        password: 'password123',
        country: 'Kenya',
      },
    }),
  );

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, {
    success: false,
    message: 'Server error during signup',
  });
});

// -----------------------------------------------------------------------------
// Login
// -----------------------------------------------------------------------------

test('login returns 400 when email is missing', async () => {
  const { res } = await invoke(authController.login, {
    body: { password: 'password123' },
  });

  assert.equal(res.statusCode, 400);
  assert.equal(serviceCalls.loginUser.length, 0);
});

test('login returns 400 when password is missing', async () => {
  const { res } = await invoke(authController.login, {
    body: { email: 'user@example.com' },
  });

  assert.equal(res.statusCode, 400);
  assert.equal(serviceCalls.loginUser.length, 0);
});

test('login authenticates the user, records the device, and returns 200', async () => {
  const user = { id: 'user-1', email: 'user@example.com' };
  const result = { success: true, user, token: 'jwt-token' };
  serviceResults.loginUser = result;

  const { req, res } = await invoke(authController.login, {
    body: { email: 'user@example.com', password: 'password123' },
  });

  assert.deepEqual(serviceCalls.loginUser, [[
    'user@example.com',
    'password123',
  ]]);
  assert.equal(deviceCalls.length, 1);
  assert.equal(deviceCalls[0].user, user);
  assert.equal(deviceCalls[0].req, req);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body, result);
});

test('login returns 401 when authentication fails and does not record a device', async () => {
  const result = { success: false, message: 'Invalid credentials' };
  serviceResults.loginUser = result;

  const { res } = await invoke(authController.login, {
    body: { email: 'user@example.com', password: 'wrong-password' },
  });

  assert.equal(res.statusCode, 401);
  assert.equal(res.body, result);
  assert.equal(deviceCalls.length, 0);
});

test('login returns 500 when the authentication service throws', async () => {
  serviceErrors.loginUser = new Error('Authentication unavailable');

  const { res } = await withMutedConsoleError(() =>
    invoke(authController.login, {
      body: { email: 'user@example.com', password: 'password123' },
    }),
  );

  assert.equal(res.statusCode, 500);
  assert.equal(res.body.message, 'Server error during login');
  assert.equal(deviceCalls.length, 0);
});

test('login returns 500 when device recording throws after successful authentication', async () => {
  serviceResults.loginUser = {
    success: true,
    user: { id: 'user-1' },
  };
  deviceError = new Error('Device storage unavailable');

  const { res } = await withMutedConsoleError(() =>
    invoke(authController.login, {
      body: { email: 'user@example.com', password: 'password123' },
    }),
  );

  assert.equal(res.statusCode, 500);
  assert.equal(res.body.message, 'Server error during login');
});

// -----------------------------------------------------------------------------
// Google sign-in
// -----------------------------------------------------------------------------

test('googleSignIn returns 400 when neither token field is provided', async () => {
  const { res } = await invoke(authController.googleSignIn);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.message, 'Google ID token is required');
  assert.equal(serviceCalls.socialLoginGoogle.length, 0);
});

test('googleSignIn accepts idToken and returns 200 on success', async () => {
  const user = { id: 'google-user-1' };
  const result = { success: true, user, token: 'jwt-token' };
  serviceResults.socialLoginGoogle = result;

  const { req, res } = await invoke(authController.googleSignIn, {
    body: { idToken: 'google-id-token' },
  });

  assert.deepEqual(serviceCalls.socialLoginGoogle, [['google-id-token']]);
  assert.equal(deviceCalls.length, 1);
  assert.equal(deviceCalls[0].user, user);
  assert.equal(deviceCalls[0].req, req);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body, result);
});

test('googleSignIn accepts credential when idToken is absent', async () => {
  await invoke(authController.googleSignIn, {
    body: { credential: 'google-credential' },
  });

  assert.deepEqual(serviceCalls.socialLoginGoogle, [['google-credential']]);
});

test('googleSignIn prefers idToken when both token fields are supplied', async () => {
  await invoke(authController.googleSignIn, {
    body: {
      idToken: 'preferred-id-token',
      credential: 'other-credential',
    },
  });

  assert.deepEqual(serviceCalls.socialLoginGoogle, [['preferred-id-token']]);
});

test('googleSignIn returns 401 when Google authentication fails', async () => {
  const result = { success: false, message: 'Invalid Google account' };
  serviceResults.socialLoginGoogle = result;

  const { res } = await invoke(authController.googleSignIn, {
    body: { idToken: 'invalid-token' },
  });

  assert.equal(res.statusCode, 401);
  assert.equal(res.body, result);
  assert.equal(deviceCalls.length, 0);
});

test('googleSignIn returns 500 when the authentication service throws', async () => {
  serviceErrors.socialLoginGoogle = new Error('Google unavailable');

  const { res } = await withMutedConsoleError(() =>
    invoke(authController.googleSignIn, {
      body: { idToken: 'google-token' },
    }),
  );

  assert.equal(res.statusCode, 500);
  assert.equal(res.body.message, 'Server error during Google sign-in');
});

test('googleSignIn returns 500 when device recording throws', async () => {
  serviceResults.socialLoginGoogle = {
    success: true,
    user: { id: 'google-user-1' },
  };
  deviceError = new Error('Device storage unavailable');

  const { res } = await withMutedConsoleError(() =>
    invoke(authController.googleSignIn, {
      body: { idToken: 'google-token' },
    }),
  );

  assert.equal(res.statusCode, 500);
  assert.equal(res.body.message, 'Server error during Google sign-in');
});

// -----------------------------------------------------------------------------
// Logout
// -----------------------------------------------------------------------------

test('logout blacklists the request token and returns 200', async () => {
  const { res } = await invoke(authController.logout, {
    token: 'token-to-blacklist',
  });

  assert.deepEqual(blacklistCalls, ['token-to-blacklist']);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    success: true,
    message: 'Logged out successfully',
  });
});

test('logout returns 500 when token blacklisting throws', async () => {
  blacklistError = new Error('Blacklist unavailable');

  const { res } = await withMutedConsoleError(() =>
    invoke(authController.logout, { token: 'token-to-blacklist' }),
  );

  assert.equal(res.statusCode, 500);
  assert.equal(res.body.message, 'Server error during logout');
});

// -----------------------------------------------------------------------------
// Email verification
// -----------------------------------------------------------------------------

test('verifyEmailAddress returns 400 when the token is missing', async () => {
  const { res } = await invoke(authController.verifyEmailAddress);

  assert.equal(res.statusCode, 400);
  assert.equal(serviceCalls.verifyEmail.length, 0);
});

test('verifyEmailAddress passes the token and returns 200 on success', async () => {
  const result = { success: true, message: 'Email verified' };
  serviceResults.verifyEmail = result;

  const { res } = await invoke(authController.verifyEmailAddress, {
    query: { token: 'verification-token' },
  });

  assert.deepEqual(serviceCalls.verifyEmail, [['verification-token']]);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body, result);
});

test('verifyEmailAddress returns 400 when verification fails', async () => {
  const result = { success: false, message: 'Invalid token' };
  serviceResults.verifyEmail = result;

  const { res } = await invoke(authController.verifyEmailAddress, {
    query: { token: 'invalid-token' },
  });

  assert.equal(res.statusCode, 400);
  assert.equal(res.body, result);
});

test('verifyEmailAddress returns 500 when the service throws', async () => {
  serviceErrors.verifyEmail = new Error('Verification unavailable');

  const { res } = await withMutedConsoleError(() =>
    invoke(authController.verifyEmailAddress, {
      query: { token: 'verification-token' },
    }),
  );

  assert.equal(res.statusCode, 500);
  assert.equal(res.body.message, 'Server error during email verification');
});

// -----------------------------------------------------------------------------
// Email-change confirmation
// -----------------------------------------------------------------------------

test('verifyEmailChange returns 400 when the token is missing', async () => {
  const { res } = await invoke(authController.verifyEmailChange);

  assert.equal(res.statusCode, 400);
  assert.equal(serviceCalls.confirmEmailChange.length, 0);
});

test('verifyEmailChange accepts a token from the query string', async () => {
  const { res } = await invoke(authController.verifyEmailChange, {
    query: { token: 'query-token' },
  });

  assert.deepEqual(serviceCalls.confirmEmailChange, [['query-token']]);
  assert.equal(res.statusCode, 200);
});

test('verifyEmailChange accepts a token from the request body', async () => {
  const { res } = await invoke(authController.verifyEmailChange, {
    body: { token: 'body-token' },
  });

  assert.deepEqual(serviceCalls.confirmEmailChange, [['body-token']]);
  assert.equal(res.statusCode, 200);
});

test('verifyEmailChange prefers the query token over the body token', async () => {
  await invoke(authController.verifyEmailChange, {
    query: { token: 'query-token' },
    body: { token: 'body-token' },
  });

  assert.deepEqual(serviceCalls.confirmEmailChange, [['query-token']]);
});

test('verifyEmailChange returns 400 when confirmation fails', async () => {
  const result = { success: false, message: 'Invalid confirmation token' };
  serviceResults.confirmEmailChange = result;

  const { res } = await invoke(authController.verifyEmailChange, {
    query: { token: 'invalid-token' },
  });

  assert.equal(res.statusCode, 400);
  assert.equal(res.body, result);
});

test('verifyEmailChange returns 500 when the service throws', async () => {
  serviceErrors.confirmEmailChange = new Error('Confirmation unavailable');

  const { res } = await withMutedConsoleError(() =>
    invoke(authController.verifyEmailChange, {
      query: { token: 'confirmation-token' },
    }),
  );

  assert.equal(res.statusCode, 500);
  assert.equal(
    res.body.message,
    'Server error during email change confirmation',
  );
});

// -----------------------------------------------------------------------------
// Resend verification
// -----------------------------------------------------------------------------

test('resendVerification returns 400 when email is missing', async () => {
  const { res } = await invoke(authController.resendVerification);

  assert.equal(res.statusCode, 400);
  assert.equal(serviceCalls.resendVerificationEmail.length, 0);
});

test('resendVerification passes the email and returns 200 on success', async () => {
  const result = { success: true, message: 'Verification email sent' };
  serviceResults.resendVerificationEmail = result;

  const { res } = await invoke(authController.resendVerification, {
    body: { email: 'user@example.com' },
  });

  assert.deepEqual(serviceCalls.resendVerificationEmail, [['user@example.com']]);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body, result);
});

test('resendVerification returns 400 when the service reports failure', async () => {
  const result = { success: false, message: 'Account already verified' };
  serviceResults.resendVerificationEmail = result;

  const { res } = await invoke(authController.resendVerification, {
    body: { email: 'user@example.com' },
  });

  assert.equal(res.statusCode, 400);
  assert.equal(res.body, result);
});

test('resendVerification returns 500 when the service throws', async () => {
  serviceErrors.resendVerificationEmail = new Error('Email provider unavailable');

  const { res } = await withMutedConsoleError(() =>
    invoke(authController.resendVerification, {
      body: { email: 'user@example.com' },
    }),
  );

  assert.equal(res.statusCode, 500);
  assert.equal(res.body.message, 'Server error during resend verification');
});

// -----------------------------------------------------------------------------
// Forgot password
// -----------------------------------------------------------------------------

test('forgotPassword returns 400 when email is missing', async () => {
  const { res } = await invoke(authController.forgotPassword);

  assert.equal(res.statusCode, 400);
  assert.equal(serviceCalls.requestPasswordReset.length, 0);
});

test('forgotPassword passes the email and returns 200 on success', async () => {
  const result = { success: true, message: 'If the account exists, an email was sent' };
  serviceResults.requestPasswordReset = result;

  const { res } = await invoke(authController.forgotPassword, {
    body: { email: 'user@example.com' },
  });

  assert.deepEqual(serviceCalls.requestPasswordReset, [['user@example.com']]);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body, result);
});

test('forgotPassword still returns 200 when the service reports failure', async () => {
  const result = { success: false, message: 'Account not found' };
  serviceResults.requestPasswordReset = result;

  const { res } = await invoke(authController.forgotPassword, {
    body: { email: 'unknown@example.com' },
  });

  assert.equal(res.statusCode, 200);
  assert.equal(res.body, result);
});

test('forgotPassword returns 500 when the service throws', async () => {
  serviceErrors.requestPasswordReset = new Error('Reset service unavailable');

  const { res } = await withMutedConsoleError(() =>
    invoke(authController.forgotPassword, {
      body: { email: 'user@example.com' },
    }),
  );

  assert.equal(res.statusCode, 500);
  assert.equal(
    res.body.message,
    'Server error during password reset request',
  );
});

// -----------------------------------------------------------------------------
// Reset password
// -----------------------------------------------------------------------------

test('resetPassword returns 400 when token is missing', async () => {
  const { res } = await invoke(authController.resetPassword, {
    body: { newPassword: 'new-password-123' },
  });

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.message, 'Reset token is required');
  assert.equal(serviceCalls.resetUserPassword.length, 0);
});

test('resetPassword returns 400 when new password is missing', async () => {
  const { res } = await invoke(authController.resetPassword, {
    body: { token: 'reset-token' },
  });

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.message, 'New password is required');
  assert.equal(serviceCalls.resetUserPassword.length, 0);
});

test('resetPassword passes token and new password and returns 200 on success', async () => {
  const result = { success: true, message: 'Password reset successfully' };
  serviceResults.resetUserPassword = result;

  const { res } = await invoke(authController.resetPassword, {
    body: {
      token: 'reset-token',
      newPassword: 'new-password-123',
    },
  });

  assert.deepEqual(serviceCalls.resetUserPassword, [[
    'reset-token',
    'new-password-123',
  ]]);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body, result);
});

test('resetPassword returns 400 when the service reports failure', async () => {
  const result = { success: false, message: 'Reset token expired' };
  serviceResults.resetUserPassword = result;

  const { res } = await invoke(authController.resetPassword, {
    body: {
      token: 'expired-token',
      newPassword: 'new-password-123',
    },
  });

  assert.equal(res.statusCode, 400);
  assert.equal(res.body, result);
});

test('resetPassword returns 500 when the service throws', async () => {
  serviceErrors.resetUserPassword = new Error('Password reset unavailable');

  const { res } = await withMutedConsoleError(() =>
    invoke(authController.resetPassword, {
      body: {
        token: 'reset-token',
        newPassword: 'new-password-123',
      },
    }),
  );

  assert.equal(res.statusCode, 500);
  assert.equal(res.body.message, 'Server error during password reset');
});
