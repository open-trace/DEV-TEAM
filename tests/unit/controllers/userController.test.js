const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const calls = {
  updateUser: [],
  verifyCurrentPassword: [],
  requestEmailChange: [],
  deleteUser: [],
  getUserSettings: [],
  updateUserSettings: [],
  setUserCountry: [],
  getUserProfile: [],
  completeOnboarding: []
};

const results = {
  verifyCurrentPassword: { success: true },
  updateUser: { id: 'user-123', email: 'old@example.com', name: 'Test User' },
  requestEmailChange: { success: true, message: 'Confirmation email sent' },
  deleteUser: { success: true },
  getUserSettings: { success: true, settings: { theme: 'light' } },
  updateUserSettings: { success: true, message: 'Settings updated' },
  setUserCountry: { success: true, country: 'Kenya' },
  getUserProfile: { success: true, user: { id: 'user-123', name: 'Test User' } },
  completeOnboarding: { success: true, message: 'Onboarding completed' }
};

const errors = {};

const authServiceMock = {
  verifyCurrentPassword: async (...args) => {
    calls.verifyCurrentPassword.push(args);
    if (errors.verifyCurrentPassword) throw errors.verifyCurrentPassword;
    return results.verifyCurrentPassword;
  },
  updateUser: async (...args) => {
    calls.updateUser.push(args);
    if (errors.updateUser) throw errors.updateUser;
    return results.updateUser;
  },
  requestEmailChange: async (...args) => {
    calls.requestEmailChange.push(args);
    if (errors.requestEmailChange) throw errors.requestEmailChange;
    return results.requestEmailChange;
  },
  deleteUser: async (...args) => {
    calls.deleteUser.push(args);
    if (errors.deleteUser) throw errors.deleteUser;
    return results.deleteUser;
  }
};

const userServiceMock = {
  getUserSettings: async (...args) => {
    calls.getUserSettings.push(args);
    if (errors.getUserSettings) throw errors.getUserSettings;
    return results.getUserSettings;
  },
  updateUserSettings: async (...args) => {
    calls.updateUserSettings.push(args);
    if (errors.updateUserSettings) throw errors.updateUserSettings;
    return results.updateUserSettings;
  },
  setUserCountry: async (...args) => {
    calls.setUserCountry.push(args);
    if (errors.setUserCountry) throw errors.setUserCountry;
    return results.setUserCountry;
  },
  getUserProfile: async (...args) => {
    calls.getUserProfile.push(args);
    if (errors.getUserProfile) throw errors.getUserProfile;
    return results.getUserProfile;
  },
  completeOnboarding: async (...args) => {
    calls.completeOnboarding.push(args);
    if (errors.completeOnboarding) throw errors.completeOnboarding;
    return results.completeOnboarding;
  }
};

const originalLoad = Module._load;

Module._load = function (request, parent, isMain) {
  if (parent?.filename?.endsWith('/src/controllers/userController.js')) {
    if (request === '../services/authService') return authServiceMock;
    if (request === '../services/userService') return userServiceMock;
  }

  return originalLoad.call(this, request, parent, isMain);
};

const controllerPath = require.resolve('../../../src/controllers/userController');
delete require.cache[controllerPath];
const userController = require(controllerPath);

Module._load = originalLoad;

const resetMocks = () => {
  for (const callsForMethod of Object.values(calls)) {
    callsForMethod.length = 0;
  }

  for (const key of Object.keys(errors)) {
    delete errors[key];
  }

  Object.assign(results, {
    updateUser: { id: 'user-123', email: 'old@example.com', name: 'Test User' },
    requestEmailChange: { success: true, message: 'Confirmation email sent' },
    deleteUser: { success: true },
    getUserSettings: { success: true, settings: { theme: 'light' } },
    updateUserSettings: { success: true, message: 'Settings updated' },
    setUserCountry: { success: true, country: 'Kenya' },
    getUserProfile: { success: true, user: { id: 'user-123', name: 'Test User' } },
    completeOnboarding: { success: true, message: 'Onboarding completed' }
  });
};

test.beforeEach(resetMocks);

const makeRequest = (overrides = {}) => ({
  user: { id: 'user-123' },
  body: {},
  ...overrides
});

const makeResponse = () => {
  const response = {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };

  return response;
};

const invoke = async (handler, request = makeRequest()) => {
  const response = makeResponse();
  await handler(request, response);
  return response;
};

const withMutedConsoleError = async (callback) => {
  const originalError = console.error;
  console.error = () => {};

  try {
    await callback();
  } finally {
    console.error = originalError;
  }
};

// -----------------------------------------------------------------------------
// Exports
// -----------------------------------------------------------------------------

test('exports all seven expected user controller handlers', () => {
  assert.deepEqual(Object.keys(userController).sort(), [
    'completeOnboarding',
    'deleteAccount',
    'getProfile',
    'getSettings',
    'setCountry',
    'updateProfile',
    'updateSettings'
  ]);
});

// -----------------------------------------------------------------------------
// getProfile
// -----------------------------------------------------------------------------

test('getProfile retrieves the authenticated user profile', async () => {
  const response = await invoke(userController.getProfile);

  assert.deepEqual(calls.getUserProfile, [['user-123']]);
  assert.equal(response.statusCode, null);
  assert.deepEqual(response.body, {
    id: 'user-123',
    name: 'Test User'
  });
});

test('getProfile returns 404 when the profile service reports failure', async () => {
  results.getUserProfile = {
    success: false,
    message: 'User not found'
  };

  const response = await invoke(userController.getProfile);

  assert.equal(response.statusCode, 404);
  assert.deepEqual(response.body, { error: 'User not found' });
});

test('getProfile returns 500 when the profile service throws', async () => {
  errors.getUserProfile = new Error('Database unavailable');

  await withMutedConsoleError(async () => {
    const response = await invoke(userController.getProfile);

    assert.equal(response.statusCode, 500);
    assert.deepEqual(response.body, {
      error: 'Failed to retrieve profile'
    });
  });
});

// -----------------------------------------------------------------------------
// updateProfile
// -----------------------------------------------------------------------------

test('updateProfile updates the supplied profile fields', async () => {
  const body = {
  currentPassword: 'CurrentPass123',
    name: 'Updated User',
    password: 'StrongPass123',
    organization: 'OpenTrace',
    profession: 'Farmer',
    intendedUsage: 'Research and agricultural planning'
  };

  const response = await invoke(userController.updateProfile, makeRequest({ body }));

  assert.deepEqual(calls.updateUser, [[
    'user-123',
    {
      name: 'Updated User',
      password: 'StrongPass123',
      organization: 'OpenTrace',
      profession: 'Farmer',
      intendedUsage: 'Research and agricultural planning'
    }
  ]]);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, results.updateUser);
  assert.equal(calls.requestEmailChange.length, 0);
});

test('updateProfile allows an update with no optional profile fields', async () => {
  const response = await invoke(userController.updateProfile);

  assert.deepEqual(calls.updateUser, [[
    'user-123',
    {
      name: undefined,
      password: undefined,
      organization: undefined,
      profession: undefined,
      intendedUsage: undefined
    }
  ]]);

  assert.equal(response.statusCode, 200);
});

test('updateProfile rejects a name shorter than two characters', async () => {
  const response = await invoke(
    userController.updateProfile,
    makeRequest({ body: { name: 'A' } })
  );

  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.body, {
    error: 'Name must be between 2 and 50 characters'
  });
  assert.equal(calls.updateUser.length, 0);
});

test('updateProfile rejects a name longer than fifty characters', async () => {
  const response = await invoke(
    userController.updateProfile,
    makeRequest({ body: { name: 'A'.repeat(51) } })
  );

  assert.equal(response.statusCode, 400);
  assert.equal(calls.updateUser.length, 0);
});

test('updateProfile rejects a non-string email', async () => {
  const response = await invoke(
    userController.updateProfile,
    makeRequest({ body: { email: ['valid@example.com'] } })
  );

  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.body, { error: 'Invalid email format' });
  assert.equal(calls.updateUser.length, 0);
});

test('updateProfile rejects an invalid email format', async () => {
  const response = await invoke(
    userController.updateProfile,
    makeRequest({ body: { email: 'not-an-email' } })
  );

  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.body, { error: 'Invalid email format' });
  assert.equal(calls.updateUser.length, 0);
});

test('updateProfile trims email before validating and requesting a change', async () => {
  results.updateUser.email = 'old@example.com';

  const response = await invoke(
    userController.updateProfile,
    makeRequest({ body: { email: '  new@example.com  ' } })
  );

  assert.equal(response.statusCode, 200);
  assert.deepEqual(calls.requestEmailChange, [
    ['user-123', '  new@example.com  ']
  ]);
  assert.equal(response.body.pendingEmail, 'new@example.com');
});

test('updateProfile rejects a password that fails password validation', async () => {
  const response = await invoke(
    userController.updateProfile,
    makeRequest({ body: { password: 'weak' } })
  );

  assert.equal(response.statusCode, 400);
  assert.equal(typeof response.body.error, 'string');
  assert.ok(response.body.error.length > 0);
  assert.equal(calls.updateUser.length, 0);
});

test('updateProfile accepts a valid password', async () => {
  const response = await invoke(
    userController.updateProfile,
    makeRequest({ body: { password: 'StrongPass123', currentPassword: 'CurrentPass123' } })
  );

  assert.equal(response.statusCode, 200);
  assert.equal(calls.updateUser.length, 1);
  assert.equal(calls.updateUser[0][1].password, 'StrongPass123');
});

test('updateProfile rejects an unknown profession', async () => {
  const response = await invoke(
    userController.updateProfile,
    makeRequest({ body: { profession: 'Unknown Profession' } })
  );

  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.body, {
    error: 'A valid role / profession is required'
  });
  assert.equal(calls.updateUser.length, 0);
});

test('updateProfile rejects a non-string profession', async () => {
  const response = await invoke(
    userController.updateProfile,
    makeRequest({ body: { profession: 123 } })
  );

  assert.equal(response.statusCode, 400);
  assert.equal(calls.updateUser.length, 0);
});

test('updateProfile normalizes profession case and whitespace', async () => {
  const response = await invoke(
    userController.updateProfile,
    makeRequest({
      body: { profession: '  ngo  /  development  practitioner  ' }
    })
  );

  assert.equal(response.statusCode, 200);
  assert.equal(
    calls.updateUser[0][1].profession,
    'NGO / Development Practitioner'
  );
});

test('updateProfile accepts role as a fallback for profession', async () => {
  const response = await invoke(
    userController.updateProfile,
    makeRequest({ body: { role: 'Researcher / Academic' } })
  );

  assert.equal(response.statusCode, 200);
  assert.equal(
    calls.updateUser[0][1].profession,
    'Researcher / Academic'
  );
});

test('updateProfile gives profession precedence over role when both are provided', async () => {
  const response = await invoke(
    userController.updateProfile,
    makeRequest({
      body: {
        profession: 'Farmer',
        role: 'Researcher / Academic'
      }
    })
  );

  assert.equal(response.statusCode, 200);
  assert.equal(calls.updateUser[0][1].profession, 'Farmer');
});

test('updateProfile rejects intended usage shorter than the allowed minimum', async () => {
  const response = await invoke(
    userController.updateProfile,
    makeRequest({ body: { intendedUsage: 'Short' } })
  );

  assert.equal(response.statusCode, 400);
  assert.equal(typeof response.body.error, 'string');
  assert.equal(calls.updateUser.length, 0);
});

test('updateProfile rejects intended usage longer than the allowed maximum', async () => {
  const response = await invoke(
    userController.updateProfile,
    makeRequest({ body: { intendedUsage: 'A'.repeat(2001) } })
  );

  assert.equal(response.statusCode, 400);
  assert.equal(typeof response.body.error, 'string');
  assert.equal(calls.updateUser.length, 0);
});

test('updateProfile rejects a non-string intended usage value', async () => {
  const response = await invoke(
    userController.updateProfile,
    makeRequest({ body: { intendedUsage: 123 } })
  );

  assert.equal(response.statusCode, 400);
  assert.equal(calls.updateUser.length, 0);
});

test('updateProfile rejects a non-string organization', async () => {
  const response = await invoke(
    userController.updateProfile,
    makeRequest({ body: { organization: 123 } })
  );

  assert.equal(response.statusCode, 400);
  assert.equal(typeof response.body.error, 'string');
  assert.equal(calls.updateUser.length, 0);
});

test('updateProfile rejects an organization longer than 191 characters', async () => {
  const response = await invoke(
    userController.updateProfile,
    makeRequest({ body: { organization: 'A'.repeat(192) } })
  );

  assert.equal(response.statusCode, 400);
  assert.equal(typeof response.body.error, 'string');
  assert.equal(calls.updateUser.length, 0);
});

test('updateProfile accepts an organization at the maximum allowed length', async () => {
  const organization = 'A'.repeat(191);

  const response = await invoke(
    userController.updateProfile,
    makeRequest({ body: { organization } })
  );

  assert.equal(response.statusCode, 200);
  assert.equal(calls.updateUser[0][1].organization, organization);
});

test('updateProfile returns 400 when the auth service returns no updated user', async () => {
  results.updateUser = null;

  const response = await invoke(userController.updateProfile);

  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.body, { error: 'Failed to update profile' });
});

test('updateProfile does not request email confirmation when the email is unchanged', async () => {
  results.updateUser.email = 'same@example.com';

  const response = await invoke(
    userController.updateProfile,
    makeRequest({ body: { email: 'same@example.com' } })
  );

  assert.equal(response.statusCode, 200);
  assert.equal(calls.requestEmailChange.length, 0);
});

test('updateProfile compares existing and supplied email addresses case-insensitively', async () => {
  results.updateUser.email = 'Same@Example.com';

  const response = await invoke(
    userController.updateProfile,
    makeRequest({ body: { email: ' same@example.com ' } })
  );

  assert.equal(response.statusCode, 200);
  assert.equal(calls.requestEmailChange.length, 0);
});

test('updateProfile starts email confirmation when the email address changes', async () => {
  results.updateUser.email = 'old@example.com';

  const response = await invoke(
    userController.updateProfile,
    makeRequest({ body: { email: 'new@example.com' } })
  );

  assert.equal(response.statusCode, 200);
  assert.deepEqual(calls.requestEmailChange, [
    ['user-123', 'new@example.com']
  ]);
  assert.deepEqual(response.body, {
    ...results.updateUser,
    emailChangePending: true,
    pendingEmail: 'new@example.com',
    message: 'Confirmation email sent'
  });
});

test('updateProfile reports email confirmation failure while preserving the profile update', async () => {
  results.updateUser.email = 'old@example.com';
  results.requestEmailChange = {
    success: false,
    message: 'Unable to send confirmation email'
  };

  const response = await invoke(
    userController.updateProfile,
    makeRequest({ body: { email: 'new@example.com', name: 'Updated User' } })
  );

  assert.equal(response.statusCode, 400);
  assert.equal(response.body.name, 'Test User');
  assert.equal(
    response.body.error,
    'Your other changes were saved, but the email address could not be changed: unable to send confirmation email'
  );
});

test('updateProfile returns 500 when the auth service throws', async () => {
  errors.updateUser = new Error('Database unavailable');

  await withMutedConsoleError(async () => {
    const response = await invoke(userController.updateProfile);

    assert.equal(response.statusCode, 500);
    assert.deepEqual(response.body, {
      error: 'Failed to update profile'
    });
  });
});

test('updateProfile returns 500 when requesting email confirmation throws', async () => {
  results.updateUser.email = 'old@example.com';
  errors.requestEmailChange = new Error('Email provider unavailable');

  await withMutedConsoleError(async () => {
    const response = await invoke(
      userController.updateProfile,
      makeRequest({ body: { email: 'new@example.com' } })
    );

    assert.equal(response.statusCode, 500);
    assert.deepEqual(response.body, {
      error: 'Failed to update profile'
    });
  });
});

// -----------------------------------------------------------------------------
// deleteAccount
// -----------------------------------------------------------------------------

test('deleteAccount requires password or Google confirmation', async () => {
  const response = await invoke(userController.deleteAccount);

  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.body, {
    error: 'Password or Google confirmation is required to delete account'
  });
  assert.equal(calls.deleteUser.length, 0);
});

test('deleteAccount accepts password confirmation', async () => {
  const response = await invoke(
    userController.deleteAccount,
    makeRequest({ body: { password: 'StrongPass123' } })
  );

  assert.equal(response.statusCode, 200);
  assert.deepEqual(calls.deleteUser, [[
    'user-123',
    { password: 'StrongPass123', idToken: undefined }
  ]]);
  assert.deepEqual(response.body, {
    message: 'Account deleted successfully'
  });
});

test('deleteAccount accepts an idToken for Google confirmation', async () => {
  const response = await invoke(
    userController.deleteAccount,
    makeRequest({ body: { idToken: 'google-id-token' } })
  );

  assert.equal(response.statusCode, 200);
  assert.deepEqual(calls.deleteUser, [[
    'user-123',
    { password: undefined, idToken: 'google-id-token' }
  ]]);
});

test('deleteAccount accepts credential as a fallback Google token', async () => {
  const response = await invoke(
    userController.deleteAccount,
    makeRequest({ body: { credential: 'google-credential' } })
  );

  assert.equal(response.statusCode, 200);
  assert.deepEqual(calls.deleteUser, [[
    'user-123',
    { password: undefined, idToken: 'google-credential' }
  ]]);
});

test('deleteAccount prefers idToken over credential when both are provided', async () => {
  const response = await invoke(
    userController.deleteAccount,
    makeRequest({
      body: {
        idToken: 'preferred-token',
        credential: 'fallback-credential'
      }
    })
  );

  assert.equal(response.statusCode, 200);
  assert.equal(calls.deleteUser[0][1].idToken, 'preferred-token');
});

test('deleteAccount returns 400 when the auth service rejects confirmation', async () => {
  results.deleteUser = {
    success: false,
    message: 'Invalid password'
  };

  const response = await invoke(
    userController.deleteAccount,
    makeRequest({ body: { password: 'WrongPass123' } })
  );

  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.body, { error: 'Invalid password' });
});

test('deleteAccount returns 503 when the payment provider prevents deletion', async () => {
  errors.deleteUser = new Error('payment provider cancellation failed');

  await withMutedConsoleError(async () => {
    const response = await invoke(
      userController.deleteAccount,
      makeRequest({ body: { password: 'StrongPass123' } })
    );

    assert.equal(response.statusCode, 503);
    assert.match(response.body.error, /account has not been deleted/i);
    assert.match(response.body.error, /subscription is still active/i);
  });
});

test('deleteAccount returns 500 for an unexpected service error', async () => {
  errors.deleteUser = new Error('Unexpected database failure');

  await withMutedConsoleError(async () => {
    const response = await invoke(
      userController.deleteAccount,
      makeRequest({ body: { password: 'StrongPass123' } })
    );

    assert.equal(response.statusCode, 500);
    assert.deepEqual(response.body, {
      error: 'Failed to delete account'
    });
  });
});

// -----------------------------------------------------------------------------
// setCountry
// -----------------------------------------------------------------------------

test('setCountry requires a country value', async () => {
  const response = await invoke(userController.setCountry);

  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.body, { error: 'Country is required' });
  assert.equal(calls.setUserCountry.length, 0);
});

test('setCountry rejects an empty country value', async () => {
  const response = await invoke(
    userController.setCountry,
    makeRequest({ body: { country: '' } })
  );

  assert.equal(response.statusCode, 400);
  assert.equal(calls.setUserCountry.length, 0);
});

test('setCountry calls the service with the authenticated user and country', async () => {
  const response = await invoke(
    userController.setCountry,
    makeRequest({ body: { country: 'Kenya' } })
  );

  assert.deepEqual(calls.setUserCountry, [['user-123', 'Kenya']]);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, results.setUserCountry);
});

test('setCountry returns 400 when the service reports failure', async () => {
  results.setUserCountry = {
    success: false,
    message: 'Country has already been set'
  };

  const response = await invoke(
    userController.setCountry,
    makeRequest({ body: { country: 'Kenya' } })
  );

  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.body, {
    error: 'Country has already been set'
  });
});

test('setCountry returns 500 when the service throws', async () => {
  errors.setUserCountry = new Error('Database unavailable');

  await withMutedConsoleError(async () => {
    const response = await invoke(
      userController.setCountry,
      makeRequest({ body: { country: 'Kenya' } })
    );

    assert.equal(response.statusCode, 500);
    assert.deepEqual(response.body, {
      error: 'Failed to set country'
    });
  });
});

// -----------------------------------------------------------------------------
// completeOnboarding
// -----------------------------------------------------------------------------

test('completeOnboarding passes the onboarding fields to the service', async () => {
  const body = {
    organization: 'OpenTrace',
    profession: 'Farmer',
    role: 'Farmer',
    intendedUsage: 'Agricultural research and planning',
    acknowledgements: {
      privacyPolicy: true,
      termsOfUse: true,
      knowledgeCentre: true
    }
  };

  const response = await invoke(
    userController.completeOnboarding,
    makeRequest({ body })
  );

  assert.deepEqual(calls.completeOnboarding, [[
    'user-123',
    {
      organization: 'OpenTrace',
      profession: 'Farmer',
      role: 'Farmer',
      intendedUsage: 'Agricultural research and planning',
      acknowledgements: body.acknowledgements
    }
  ]]);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, results.completeOnboarding);
});

test('completeOnboarding passes undefined optional fields to the service', async () => {
  const response = await invoke(userController.completeOnboarding);

  assert.deepEqual(calls.completeOnboarding, [[
    'user-123',
    {
      organization: undefined,
      profession: undefined,
      role: undefined,
      intendedUsage: undefined,
      acknowledgements: undefined
    }
  ]]);

  assert.equal(response.statusCode, 200);
});

test('completeOnboarding returns 404 when the user does not exist', async () => {
  results.completeOnboarding = {
    success: false,
    message: 'User not found'
  };

  const response = await invoke(userController.completeOnboarding);

  assert.equal(response.statusCode, 404);
  assert.deepEqual(response.body, { error: 'User not found' });
});

test('completeOnboarding returns 400 with missing acknowledgement details', async () => {
  results.completeOnboarding = {
    success: false,
    message: 'Please accept all required acknowledgements',
    missing: ['termsOfUse', 'knowledgeCentre']
  };

  const response = await invoke(userController.completeOnboarding);

  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.body, {
    error: 'Please accept all required acknowledgements',
    missing: ['termsOfUse', 'knowledgeCentre']
  });
});

test('completeOnboarding omits missing when the service does not provide it', async () => {
  results.completeOnboarding = {
    success: false,
    message: 'Invalid onboarding details'
  };

  const response = await invoke(userController.completeOnboarding);

  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.body, {
    error: 'Invalid onboarding details'
  });
  assert.equal(Object.hasOwn(response.body, 'missing'), false);
});

test('completeOnboarding returns 500 when the service throws', async () => {
  errors.completeOnboarding = new Error('Database unavailable');

  await withMutedConsoleError(async () => {
    const response = await invoke(userController.completeOnboarding);

    assert.equal(response.statusCode, 500);
    assert.deepEqual(response.body, {
      error: 'Failed to complete onboarding'
    });
  });
});

// -----------------------------------------------------------------------------
// getSettings
// -----------------------------------------------------------------------------

test('getSettings retrieves settings for the authenticated user', async () => {
  const response = await invoke(userController.getSettings);

  assert.deepEqual(calls.getUserSettings, [['user-123']]);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, {
    success: true,
    settings: { theme: 'light' }
  });
});

test('getSettings returns 404 when the service reports failure', async () => {
  results.getUserSettings = {
    success: false,
    message: 'Settings not found'
  };

  const response = await invoke(userController.getSettings);

  assert.equal(response.statusCode, 404);
  assert.deepEqual(response.body, { error: 'Settings not found' });
});

test('getSettings returns 500 when the service throws', async () => {
  errors.getUserSettings = new Error('Database unavailable');

  await withMutedConsoleError(async () => {
    const response = await invoke(userController.getSettings);

    assert.equal(response.statusCode, 500);
    assert.deepEqual(response.body, {
      error: 'Failed to retrieve settings'
    });
  });
});

// -----------------------------------------------------------------------------
// updateSettings
// -----------------------------------------------------------------------------

test('updateSettings rejects an empty settings object', async () => {
  const response = await invoke(userController.updateSettings);

  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.body, {
    error: 'At least one setting must be provided'
  });
  assert.equal(calls.updateUserSettings.length, 0);
});

test('updateSettings rejects a null request body', async () => {
  const response = await invoke(
    userController.updateSettings,
    makeRequest({ body: null })
  );

  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.body, {
    error: 'At least one setting must be provided'
  });
  assert.equal(calls.updateUserSettings.length, 0);
});

test('updateSettings passes the supplied settings to the service', async () => {
  const updates = {
    theme: 'dark',
    notifications: false
  };

  const response = await invoke(
    userController.updateSettings,
    makeRequest({ body: updates })
  );

  assert.deepEqual(calls.updateUserSettings, [['user-123', updates]]);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, results.updateUserSettings);
});

test('updateSettings returns 400 when the service reports failure', async () => {
  results.updateUserSettings = {
    success: false,
    message: 'Invalid settings'
  };

  const response = await invoke(
    userController.updateSettings,
    makeRequest({ body: { theme: 'unknown' } })
  );

  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.body, { error: 'Invalid settings' });
});

test('updateSettings returns 500 when the service throws', async () => {
  errors.updateUserSettings = new Error('Database unavailable');

  await withMutedConsoleError(async () => {
    const response = await invoke(
      userController.updateSettings,
      makeRequest({ body: { theme: 'dark' } })
    );

    assert.equal(response.statusCode, 500);
    assert.deepEqual(response.body, {
      error: 'Failed to update settings'
    });
  });
});
