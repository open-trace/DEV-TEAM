// Test authentication service
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const bcrypt = require('bcryptjs');

process.env.JWT_SECRET = 'unit-test-secret-do-not-use-in-production';
process.env.JWT_EXPIRE = '1h';
process.env.GOOGLE_CLIENT_ID = 'unit-test-google-client-id';

const prismaMock = {
  user: {
    findUnique: async () => null,
    create: async ({ data }) => ({
      id: 'test-user-id',
      createdAt: new Date(),
      ...data
    }),
    delete: async (args) => ({ id: args.where.id }),
    update: async ({ data }) => ({
      id: 'test-user-id',
      email: 'tina@example.com',
      name: 'Tina Manga',
      country: 'Kenya',
      organization: null,
      profession: null,
      intendedUsage: null,
      createdAt: new Date(),
      ...data
    })
  }
};

let verificationEmailShouldFail = false;
let passwordChangedEmailCalls = 0;
let passwordChangedEmailShouldFail = false;
let passwordResetEmailCalls = 0;
let passwordResetEmailShouldFail = false;
let passwordResetEmailDetails = null;
let emailChangeVerificationCalls = 0;
let emailChangeRequestedCalls = 0;
let emailChangeEmailShouldFail = false;
let emailChangedCalls = [];
let emailChangedEmailShouldFail = false;
let googleVerificationShouldFail = false;
let googleVerifiedSubject = 'google-user-123';
let googleVerifiedEmail = 'tina@example.com';
let googleEmailVerified = true;
let googleVerifiedName = 'Tina Manga';
let googleVerificationCalls = 0;
let stripeCancellationCalls = 0;
let stripeCancellationShouldFail = false;
let accountDeletedEmailCalls = [];
let accountDeletedEmailShouldFail = false;
let deleteCalls = 0;
let deleteArgs = null;

const emailMock = {
  sendVerificationEmail: async () => {
    verificationEmailCalls += 1;

    if (verificationEmailShouldFail) {
      throw new Error('Email provider unavailable');
    }
  },
  sendPasswordResetEmail: async (details) => {
    passwordResetEmailCalls += 1;
    passwordResetEmailDetails = details;

    if (passwordResetEmailShouldFail) {
      throw new Error('Email provider unavailable');
    }
  },
  sendPasswordChangedEmail: async () => {
    passwordChangedEmailCalls += 1;
    if (passwordChangedEmailShouldFail) {
      throw new Error('Email provider unavailable');
    }
  },
  sendEmailChangeVerificationEmail: async () => {
    emailChangeVerificationCalls += 1;
    if (emailChangeEmailShouldFail) {
      throw new Error('Email provider unavailable');
    }
  },
  sendEmailChangeRequestedEmail: async () => {
    emailChangeRequestedCalls += 1;
  },
  sendEmailChangedEmail: async (details) => {
    emailChangedCalls.push(details);

    if (emailChangedEmailShouldFail) {
      throw new Error('Email provider unavailable');
    }
  },
  sendAccountDeletedEmail: async (details) => {
    accountDeletedEmailCalls.push(details);

    if (accountDeletedEmailShouldFail) {
      throw new Error('Email provider unavailable');
    }
  }
};

const stripeMock = {
  cancelSubscriptionForAccountDeletion: async () => {
    stripeCancellationCalls += 1;

    if (stripeCancellationShouldFail) {
      throw new Error('Stripe unavailable');
    }

    return { cancelled: false, stripeSubscriptionId: null };
  }
};

class PrismaClientMock {
  constructor() {
    this.user = prismaMock.user;
  }
}

class OAuth2ClientMock {
  async verifyIdToken() {
    googleVerificationCalls += 1;

    if (googleVerificationShouldFail) {
      throw new Error('Invalid Google token');
    }

    return {
      getPayload: () => ({
        sub: googleVerifiedSubject,
        email: googleVerifiedEmail,
        email_verified: googleEmailVerified,
        name: googleVerifiedName
      })
    };
  }
}

// Replace external dependencies before loading the service.
const originalLoad = Module._load;

Module._load = function (request, parent, isMain) {
  if (request === '@prisma/client') {
    return { PrismaClient: PrismaClientMock };
  }

  if (request === 'google-auth-library') {
    return { OAuth2Client: OAuth2ClientMock };
  }

  if (
    parent &&
    parent.filename &&
    parent.filename.endsWith('/src/services/authService.js')
  ) {
    if (request === './emailService') return emailMock;
    if (request === './stripeService') return stripeMock;
  }

  return originalLoad.call(this, request, parent, isMain);
};

const authService = require('../../../src/services/authService');

Module._load = originalLoad;

const {
  registerUser,
  loginUser,
  updateUser,
  requestEmailChange,
  confirmEmailChange,
  deleteUser,
  verifyEmail,
  resendVerificationEmail,
  requestPasswordReset,
  resetUserPassword,
  socialLoginGoogle
} = authService;

let findUniqueCalls;
let createCalls;
let verificationEmailCalls;
let updateCalls;
let updateArgs;

function resetMocks() {
  findUniqueCalls = 0;
  createCalls = 0;
  verificationEmailCalls = 0;
  verificationEmailShouldFail = false;
  passwordChangedEmailCalls = 0;
  passwordChangedEmailShouldFail = false;
  passwordResetEmailCalls = 0;
  passwordResetEmailShouldFail = false;
  passwordResetEmailDetails = null;
  emailChangeVerificationCalls = 0;
  emailChangeRequestedCalls = 0;
  emailChangeEmailShouldFail = false;
  emailChangedCalls = [];
  emailChangedEmailShouldFail = false;
  updateCalls = 0;
  updateArgs = null;
  googleVerificationShouldFail = false;
  googleVerifiedSubject = 'google-user-123';
  googleVerifiedEmail = 'tina@example.com';
  googleEmailVerified = true;
  googleVerifiedName = 'Tina Manga';
  googleVerificationCalls = 0;
  stripeCancellationCalls = 0;
  stripeCancellationShouldFail = false;
  accountDeletedEmailCalls = [];
  accountDeletedEmailShouldFail = false;
  deleteCalls = 0;
  deleteArgs = null;

  prismaMock.user.delete = async (args) => {
    deleteCalls += 1;
    deleteArgs = args;
    return { id: args.where.id };
  };

  prismaMock.user.findUnique = async () => {
    findUniqueCalls += 1;
    return null;
  };

  prismaMock.user.create = async ({ data }) => {
    createCalls += 1;
    return {
      id: 'test-user-id',
      createdAt: new Date(),
      ...data
    };
  };

  prismaMock.user.update = async (args) => {
    updateCalls += 1;
    updateArgs = args;
    const { data } = args;
    return {
      id: 'test-user-id',
      email: 'tina@example.com',
      name: 'Tina Manga',
      country: 'Kenya',
      organization: null,
      profession: null,
      intendedUsage: null,
      createdAt: new Date(),
      ...data
    };
  };
}

test.beforeEach(resetMocks);

// Registration tests

test('registration rejects an invalid email without querying the database', async () => {
  const result = await registerUser('invalid-email', 'StrongPass123', 'Tina', 'Kenya');

  assert.equal(result.success, false);
  assert.equal(result.message, 'Invalid email format');
  assert.equal(findUniqueCalls, 0);
  assert.equal(createCalls, 0);
});

test('registration rejects an invalid password', async () => {
  const result = await registerUser('tina@example.com', 'weak', 'Tina', 'Kenya');

  assert.equal(result.success, false);
  assert.equal(findUniqueCalls, 0);
  assert.equal(createCalls, 0);
});

test('registration rejects an invalid name', async () => {
  const result = await registerUser('tina@example.com', 'StrongPass123', 'T', 'Kenya');

  assert.equal(result.success, false);
  assert.equal(result.message, 'Name must be between 2 and 50 characters');
  assert.equal(findUniqueCalls, 0);
  assert.equal(createCalls, 0);
});

test('registration rejects an invalid country', async () => {
  const result = await registerUser(
    'tina@example.com',
    'StrongPass123',
    'Tina',
    'NotARealCountry'
  );

  assert.equal(result.success, false);
  assert.equal(result.message, 'A valid country is required');
  assert.equal(findUniqueCalls, 0);
  assert.equal(createCalls, 0);
});

test('registration rejects an existing email', async () => {
  prismaMock.user.findUnique = async () => {
    findUniqueCalls += 1;
    return { id: 'existing-user-id' };
  };

  const result = await registerUser(
    'tina@example.com',
    'StrongPass123',
    'Tina',
    'Kenya'
  );

  assert.equal(result.success, false);
  assert.equal(result.message, 'User already exists with this email');
  assert.equal(findUniqueCalls, 1);
  assert.equal(createCalls, 0);
});

test('registration creates an unverified user with normalized details', async () => {
  const result = await registerUser(
    'TINA@EXAMPLE.COM',
    'StrongPass123',
    'Tina Manga',
    ' kenya '
  );

  assert.equal(result.success, true);
  assert.equal(result.user.email, 'tina@example.com');
  assert.equal(result.user.name, 'Tina Manga');
  assert.equal(result.user.country, 'Kenya');
  assert.equal(result.user.emailVerified, false);
  assert.equal(Object.hasOwn(result.user, 'password'), false);

  assert.equal(findUniqueCalls, 1);
  assert.equal(createCalls, 1);
  assert.equal(verificationEmailCalls, 1);
});

test('registration stores a password hash and verification expiry', async () => {
  let createdData;

  prismaMock.user.create = async ({ data }) => {
    createdData = data;
    return {
      id: 'test-user-id',
      createdAt: new Date(),
      ...data
    };
  };

  await registerUser(
    'tina@example.com',
    'StrongPass123',
    'Tina',
    'Kenya'
  );

  assert.notEqual(createdData.password, 'StrongPass123');
  assert.equal(
    await bcrypt.compare('StrongPass123', createdData.password),
    true
  );
  assert.equal(createdData.emailVerified, false);
  assert.equal(typeof createdData.emailVerificationToken, 'string');
  assert.equal(createdData.emailVerificationToken.length, 64);
  assert.ok(createdData.emailVerificationExpires instanceof Date);
  assert.ok(createdData.emailVerificationExpires.getTime() > Date.now());
});

test('registration succeeds when verification email delivery fails', async () => {
  verificationEmailShouldFail = true;

  const originalError = console.error;
  console.error = () => {};

  try {
    const result = await registerUser(
      'tina@example.com',
      'StrongPass123',
      'Tina',
      'Kenya'
    );

    assert.equal(result.success, true);
    assert.equal(createCalls, 1);
  } finally {
    console.error = originalError;
  }
});

test('registration returns a safe error when database creation fails', async () => {
  prismaMock.user.create = async () => {
    throw new Error('Database error');
  };

  const originalError = console.error;
  console.error = () => {};

  try {
    const result = await registerUser(
      'tina@example.com',
      'StrongPass123',
      'Tina',
      'Kenya'
    );

    assert.equal(result.success, false);
    assert.equal(result.message, 'Registration failed. Please try again.');
  } finally {
    console.error = originalError;
  }
});

// Login tests

test('login rejects missing credentials', async () => {
  const result = await loginUser('', '');

  assert.equal(result.success, false);
  assert.equal(result.message, 'Email and password are required');
  assert.equal(findUniqueCalls, 0);
});

test('login rejects an unknown email', async () => {
  const result = await loginUser('unknown@example.com', 'StrongPass123');

  assert.equal(result.success, false);
  assert.equal(result.message, 'Invalid email or password');
  assert.equal(findUniqueCalls, 1);
});

test('login rejects an account whose email is not verified', async () => {
  prismaMock.user.findUnique = async () => {
    findUniqueCalls += 1;
    return {
      id: 'test-user-id',
      email: 'tina@example.com',
      emailVerified: false,
      password: 'some-hash'
    };
  };

  const result = await loginUser('tina@example.com', 'StrongPass123');

  assert.equal(result.success, false);
  assert.equal(
    result.message,
    'Please verify your email before logging in'
  );
});

test('login directs social accounts to Google sign-in', async () => {
  prismaMock.user.findUnique = async () => {
    findUniqueCalls += 1;
    return {
      id: 'google-user-id',
      email: 'tina@example.com',
      emailVerified: true,
      password: null
    };
  };

  const result = await loginUser('tina@example.com', 'StrongPass123');

  assert.equal(result.success, false);
  assert.match(result.message, /Google sign-in/);
});

test('login rejects an incorrect password', async () => {
  const passwordHash = await bcrypt.hash('CorrectPass123', 4);

  prismaMock.user.findUnique = async () => {
    findUniqueCalls += 1;
    return {
      id: 'test-user-id',
      email: 'tina@example.com',
      emailVerified: true,
      password: passwordHash
    };
  };

  const result = await loginUser('tina@example.com', 'WrongPass123');

  assert.equal(result.success, false);
  assert.equal(result.message, 'Invalid email or password');
});

test('login accepts valid credentials and returns a token without the password', async () => {
  const passwordHash = await bcrypt.hash('StrongPass123', 4);

  prismaMock.user.findUnique = async () => {
    findUniqueCalls += 1;
    return {
      id: 'test-user-id',
      email: 'tina@example.com',
      name: 'Tina Manga',
      country: 'Kenya',
      emailVerified: true,
      password: passwordHash,
      createdAt: new Date()
    };
  };

  const result = await loginUser('TINA@EXAMPLE.COM', 'StrongPass123');

  assert.equal(result.success, true);
  assert.equal(typeof result.token, 'string');
  assert.equal(result.user.id, 'test-user-id');
  assert.equal(result.user.email, 'tina@example.com');
  assert.equal(result.user.name, 'Tina Manga');
  assert.equal(result.user.country, 'Kenya');
  assert.equal(Object.hasOwn(result.user, 'password'), false);
  assert.equal(result.message, 'Login successful');
});

test('login returns a safe error when the database fails', async () => {
  prismaMock.user.findUnique = async () => {
    throw new Error('Database error');
  };

  const originalError = console.error;
  console.error = () => {};

  try {
    const result = await loginUser('tina@example.com', 'StrongPass123');

    assert.equal(result.success, false);
    assert.equal(result.message, 'Login failed. Please try again.');
  } finally {
    console.error = originalError;
  }
});


// User profile update tests

test('updateUser updates profile fields and excludes email changes', async () => {
  const result = await updateUser('test-user-id', {
    name: 'Updated Name',
    organization: '  OpenTrace  ',
    profession: 'Developer',
    intendedUsage: '  Research  ',
    email: 'new@example.com'
  });

  assert.equal(updateCalls, 1);
  assert.deepEqual(updateArgs.where, { id: 'test-user-id' });
  assert.equal(updateArgs.data.name, 'Updated Name');
  assert.equal(updateArgs.data.organization, 'OpenTrace');
  assert.equal(updateArgs.data.profession, 'Developer');
  assert.equal(updateArgs.data.intendedUsage, 'Research');
  assert.equal(updateArgs.data.email, undefined);
  assert.equal(result.name, 'Updated Name');
});

test('updateUser converts a blank organization to null', async () => {
  await updateUser('test-user-id', {
    organization: '   '
  });

  assert.equal(updateArgs.data.organization, null);
});

test('updateUser hashes a new password and sends a notification', async () => {
  await updateUser('test-user-id', {
    password: 'NewStrongPass123'
  });

  assert.equal(updateCalls, 1);
  assert.notEqual(updateArgs.data.password, 'NewStrongPass123');
  assert.equal(
    await bcrypt.compare('NewStrongPass123', updateArgs.data.password),
    true
  );
  assert.equal(passwordChangedEmailCalls, 1);
});

test('updateUser does not send a password notification when password is unchanged', async () => {
  await updateUser('test-user-id', {
    name: 'Updated Name'
  });

  assert.equal(passwordChangedEmailCalls, 0);
});

test('updateUser rethrows database errors', async () => {
  prismaMock.user.update = async () => {
    throw new Error('Database unavailable');
  };

  const originalConsoleError = console.error;
  console.error = () => {};

  try {
    await assert.rejects(
      updateUser('test-user-id', { name: 'Updated Name' }),
      /Database unavailable/
    );
  } finally {
    console.error = originalConsoleError;
  }
});

// Email change request tests

test('requestEmailChange rejects an invalid email', async () => {
  const result = await requestEmailChange('test-user-id', 'invalid-email');

  assert.equal(result.success, false);
  assert.equal(result.message, 'A valid email address is required');
  assert.equal(findUniqueCalls, 0);
});

test('requestEmailChange rejects a missing user', async () => {
  const result = await requestEmailChange('missing-user-id', 'new@example.com');

  assert.equal(result.success, false);
  assert.equal(result.message, 'User not found');
  assert.equal(findUniqueCalls, 1);
});

test('requestEmailChange rejects the current email address', async () => {
  prismaMock.user.findUnique = async () => {
    findUniqueCalls += 1;
    return {
      id: 'test-user-id',
      email: 'tina@example.com',
      name: 'Tina Manga'
    };
  };

  const result = await requestEmailChange('test-user-id', 'TINA@EXAMPLE.COM');

  assert.equal(result.success, false);
  assert.equal(result.message, 'This is already your email address');
  assert.equal(findUniqueCalls, 1);
  assert.equal(updateCalls, 0);
});

test('requestEmailChange rejects an email already in use', async () => {
  prismaMock.user.findUnique = async ({ where }) => {
    findUniqueCalls += 1;

    if (where.id) {
      return {
        id: 'test-user-id',
        email: 'tina@example.com',
        name: 'Tina Manga'
      };
    }

    return { id: 'existing-user-id' };
  };

  const result = await requestEmailChange('test-user-id', 'taken@example.com');

  assert.equal(result.success, false);
  assert.equal(result.message, 'That email address is already in use');
  assert.equal(findUniqueCalls, 2);
  assert.equal(updateCalls, 0);
});

test('requestEmailChange stores the pending email and sends both notifications', async () => {
  prismaMock.user.findUnique = async ({ where }) => {
    findUniqueCalls += 1;

    if (where.id) {
      return {
        id: 'test-user-id',
        email: 'tina@example.com',
        name: 'Tina Manga'
      };
    }

    return null;
  };

  const result = await requestEmailChange(
    'test-user-id',
    ' NEW@EXAMPLE.COM '
  );

  assert.equal(result.success, true);
  assert.match(result.message, /new@example.com/);
  assert.equal(updateCalls, 1);
  assert.deepEqual(updateArgs.where, { id: 'test-user-id' });
  assert.equal(updateArgs.data.pendingEmail, 'new@example.com');
  assert.ok(updateArgs.data.emailChangeToken);
  assert.ok(updateArgs.data.emailChangeExpires instanceof Date);
  assert.equal(emailChangeVerificationCalls, 1);
  assert.equal(emailChangeRequestedCalls, 1);
});

test('requestEmailChange returns a safe error when email delivery fails', async () => {
  prismaMock.user.findUnique = async ({ where }) => {
    findUniqueCalls += 1;

    if (where.id) {
      return {
        id: 'test-user-id',
        email: 'tina@example.com',
        name: 'Tina Manga'
      };
    }

    return null;
  };

  emailChangeEmailShouldFail = true;

  const originalConsoleError = console.error;
  console.error = () => {};

  try {
    const result = await requestEmailChange(
      'test-user-id',
      'new@example.com'
    );

    assert.equal(result.success, false);
    assert.equal(result.message, 'Something went wrong. Please try again.');
    assert.equal(emailChangeVerificationCalls, 1);
    assert.equal(emailChangeRequestedCalls, 0);
  } finally {
    console.error = originalConsoleError;
  }
});

test('requestEmailChange returns a safe error when database update fails', async () => {
  prismaMock.user.findUnique = async ({ where }) => {
    findUniqueCalls += 1;

    if (where.id) {
      return {
        id: 'test-user-id',
        email: 'tina@example.com',
        name: 'Tina Manga'
      };
    }

    return null;
  };

  prismaMock.user.update = async () => {
    throw new Error('Database unavailable');
  };

  const originalConsoleError = console.error;
  console.error = () => {};

  try {
    const result = await requestEmailChange(
      'test-user-id',
      'new@example.com'
    );

    assert.equal(result.success, false);
    assert.equal(result.message, 'Something went wrong. Please try again.');
    assert.equal(emailChangeVerificationCalls, 0);
    assert.equal(emailChangeRequestedCalls, 0);
  } finally {
    console.error = originalConsoleError;
  }
});

// Confirm email change tests

// Confirm email change tests

test('confirmEmailChange rejects a missing token', async () => {
  const result = await confirmEmailChange();

  assert.equal(result.success, false);
  assert.equal(result.message, 'Confirmation token is required');
  assert.equal(findUniqueCalls, 0);
});

test('confirmEmailChange rejects an invalid token', async () => {
  prismaMock.user.findUnique = async () => {
    findUniqueCalls += 1;
    return null;
  };

  const result = await confirmEmailChange('invalid-token');

  assert.equal(result.success, false);
  assert.equal(result.message, 'Invalid or expired confirmation link');
  assert.equal(updateCalls, 0);
});

test('confirmEmailChange rejects a user without a pending email', async () => {
  prismaMock.user.findUnique = async () => ({
    id: 'test-user-id',
    email: 'tina@example.com',
    pendingEmail: null
  });

  const result = await confirmEmailChange('valid-token');

  assert.equal(result.success, false);
  assert.equal(result.message, 'Invalid or expired confirmation link');
  assert.equal(updateCalls, 0);
});

test('confirmEmailChange rejects an expired confirmation link', async () => {
  prismaMock.user.findUnique = async () => ({
    id: 'test-user-id',
    email: 'tina@example.com',
    pendingEmail: 'new@example.com',
    emailChangeExpires: new Date(Date.now() - 60000)
  });

  const result = await confirmEmailChange('expired-token');

  assert.equal(result.success, false);
  assert.equal(
    result.message,
    'Confirmation link has expired. Please request the change again.'
  );
  assert.equal(updateCalls, 0);
});

test('confirmEmailChange clears the pending change if the new address is taken', async () => {
  let lookupCalls = 0;

  prismaMock.user.findUnique = async () => {
    lookupCalls += 1;

    if (lookupCalls === 1) {
      return {
        id: 'test-user-id',
        email: 'tina@example.com',
        pendingEmail: 'new@example.com',
        emailChangeExpires: new Date(Date.now() + 60000)
      };
    }

    return { id: 'another-user-id', email: 'new@example.com' };
  };

  const result = await confirmEmailChange('valid-token');

  assert.equal(result.success, false);
  assert.equal(result.message, 'That email address is already in use');
  assert.equal(updateCalls, 1);
  assert.deepEqual(updateArgs.data, {
    pendingEmail: null,
    emailChangeToken: null,
    emailChangeExpires: null
  });
  assert.equal(emailChangedCalls.length, 0);
});

test('confirmEmailChange updates the email and notifies both addresses', async () => {
  let lookupCalls = 0;

  prismaMock.user.findUnique = async () => {
    lookupCalls += 1;

    if (lookupCalls === 1) {
      return {
        id: 'test-user-id',
        email: 'tina@example.com',
        name: 'Tina Manga',
        pendingEmail: 'new@example.com',
        emailChangeExpires: new Date(Date.now() + 60000)
      };
    }

    return null;
  };

  prismaMock.user.update = async (args) => {
    updateCalls += 1;
    updateArgs = args;

    return {
      id: 'test-user-id',
      email: args.data.email,
      name: 'Tina Manga'
    };
  };

  const result = await confirmEmailChange('valid-token');

  assert.equal(result.success, true);
  assert.equal(
    result.message,
    'Your email address has been updated. Please sign in with your new address.'
  );
  assert.equal(result.user.email, 'new@example.com');
  assert.equal(updateCalls, 1);
  assert.equal(updateArgs.data.email, 'new@example.com');
  assert.equal(updateArgs.data.emailVerified, true);
  assert.equal(updateArgs.data.pendingEmail, null);
  assert.equal(updateArgs.data.emailChangeToken, null);
  assert.equal(updateArgs.data.emailChangeExpires, null);
  assert.deepEqual(
    emailChangedCalls.map((call) => call.toEmail),
    ['tina@example.com', 'new@example.com']
  );
});

test('confirmEmailChange returns a safe error when notification delivery fails', async () => {
  let lookupCalls = 0;

  prismaMock.user.findUnique = async () => {
    lookupCalls += 1;

    if (lookupCalls === 1) {
      return {
        id: 'test-user-id',
        email: 'tina@example.com',
        name: 'Tina Manga',
        pendingEmail: 'new@example.com',
        emailChangeExpires: new Date(Date.now() + 60000)
      };
    }

    return null;
  };

  prismaMock.user.update = async () => ({
    id: 'test-user-id',
    email: 'new@example.com',
    name: 'Tina Manga'
  });

  emailChangedEmailShouldFail = true;

  const originalConsoleError = console.error;
  console.error = () => {};

  try {
    const result = await confirmEmailChange('valid-token');

    assert.equal(result.success, false);
    assert.equal(
      result.message,
      'Could not confirm the email change. Please try again.'
    );
    assert.equal(emailChangedCalls.length, 1);
  } finally {
    console.error = originalConsoleError;
  }
});

// Account deletion tests

test('deleteUser rejects a user who does not exist', async () => {
  const result = await deleteUser('missing-user', { password: 'CorrectPass123' });

  assert.equal(result.success, false);
  assert.equal(result.message, 'User not found');
  assert.equal(stripeCancellationCalls, 0);
  assert.equal(deleteCalls, 0);
});

test('deleteUser requires a password for password-based accounts', async () => {
  prismaMock.user.findUnique = async () => ({
    id: 'test-user-id',
    email: 'tina@example.com',
    password: 'stored-password-hash',
    googleId: null
  });

  const result = await deleteUser('test-user-id');

  assert.equal(result.success, false);
  assert.equal(result.message, 'Password is required to delete account');
  assert.equal(stripeCancellationCalls, 0);
  assert.equal(deleteCalls, 0);
});

test('deleteUser rejects an incorrect password', async () => {
  const passwordHash = await bcrypt.hash('CorrectPass123', 4);

  prismaMock.user.findUnique = async () => ({
    id: 'test-user-id',
    email: 'tina@example.com',
    password: passwordHash,
    googleId: null
  });

  const result = await deleteUser('test-user-id', {
    password: 'WrongPass123'
  });

  assert.equal(result.success, false);
  assert.equal(result.message, 'Incorrect password');
  assert.equal(stripeCancellationCalls, 0);
  assert.equal(deleteCalls, 0);
});

test('deleteUser rejects accounts without a supported identity method', async () => {
  prismaMock.user.findUnique = async () => ({
    id: 'test-user-id',
    email: 'tina@example.com',
    password: null,
    googleId: null
  });

  const result = await deleteUser('test-user-id');

  assert.equal(result.success, false);
  assert.equal(
    result.message,
    'Unable to verify identity for this account'
  );
  assert.equal(stripeCancellationCalls, 0);
  assert.equal(deleteCalls, 0);
});

test('deleteUser requires Google confirmation for Google-only accounts', async () => {
  prismaMock.user.findUnique = async () => ({
    id: 'test-user-id',
    email: 'tina@example.com',
    password: null,
    googleId: 'google-user-123'
  });

  const result = await deleteUser('test-user-id');

  assert.equal(result.success, false);
  assert.equal(
    result.message,
    'Google confirmation is required to delete this account'
  );
  assert.equal(googleVerificationCalls, 0);
  assert.equal(deleteCalls, 0);
});

test('deleteUser rejects an invalid Google confirmation token', async () => {
  prismaMock.user.findUnique = async () => ({
    id: 'test-user-id',
    email: 'tina@example.com',
    password: null,
    googleId: 'google-user-123'
  });

  googleVerificationShouldFail = true;

  const originalConsoleError = console.error;
  console.error = () => {};

  try {
    const result = await deleteUser('test-user-id', {
      idToken: 'invalid-google-token'
    });

    assert.equal(result.success, false);
    assert.equal(result.message, 'Invalid or expired Google token');
    assert.equal(googleVerificationCalls, 1);
    assert.equal(stripeCancellationCalls, 0);
    assert.equal(deleteCalls, 0);
  } finally {
    console.error = originalConsoleError;
  }
});

test('deleteUser rejects a Google token belonging to another account', async () => {
  prismaMock.user.findUnique = async () => ({
    id: 'test-user-id',
    email: 'tina@example.com',
    password: null,
    googleId: 'different-google-user'
  });

  const result = await deleteUser('test-user-id', {
    idToken: 'valid-google-token'
  });

  assert.equal(result.success, false);
  assert.equal(
    result.message,
    'Google account does not match this account'
  );
  assert.equal(googleVerificationCalls, 1);
  assert.equal(stripeCancellationCalls, 0);
  assert.equal(deleteCalls, 0);
});

test('deleteUser deletes a password account after successful confirmation and Stripe cancellation', async () => {
  const passwordHash = await bcrypt.hash('CorrectPass123', 4);

  prismaMock.user.findUnique = async () => ({
    id: 'test-user-id',
    email: 'tina@example.com',
    name: 'Tina Manga',
    password: passwordHash,
    googleId: null
  });

  const result = await deleteUser('test-user-id', {
    password: 'CorrectPass123'
  });

  assert.equal(result.success, true);
  assert.equal(result.message, 'Account deleted successfully');
  assert.equal(stripeCancellationCalls, 1);
  assert.equal(accountDeletedEmailCalls.length, 1);
  assert.deepEqual(accountDeletedEmailCalls[0], {
    toEmail: 'tina@example.com',
    name: 'Tina Manga'
  });
  assert.equal(deleteCalls, 1);
  assert.deepEqual(deleteArgs, {
    where: { id: 'test-user-id' }
  });
});

test('deleteUser deletes a Google-only account after successful Google confirmation', async () => {
  prismaMock.user.findUnique = async () => ({
    id: 'test-user-id',
    email: 'tina@example.com',
    name: 'Tina Manga',
    password: null,
    googleId: 'google-user-123'
  });

  const result = await deleteUser('test-user-id', {
    idToken: 'valid-google-token'
  });

  assert.equal(result.success, true);
  assert.equal(googleVerificationCalls, 1);
  assert.equal(stripeCancellationCalls, 1);
  assert.equal(deleteCalls, 1);
});

test('deleteUser does not delete the account when Stripe cancellation fails', async () => {
  const passwordHash = await bcrypt.hash('CorrectPass123', 4);

  prismaMock.user.findUnique = async () => ({
    id: 'test-user-id',
    email: 'tina@example.com',
    name: 'Tina Manga',
    password: passwordHash,
    googleId: null
  });

  stripeCancellationShouldFail = true;

  const originalConsoleError = console.error;
  console.error = () => {};

  try {
    await assert.rejects(
      deleteUser('test-user-id', { password: 'CorrectPass123' }),
      {
        message: 'Unable to cancel the subscription with the payment provider'
      }
    );

    assert.equal(stripeCancellationCalls, 1);
    assert.equal(accountDeletedEmailCalls.length, 0);
    assert.equal(deleteCalls, 0);
  } finally {
    console.error = originalConsoleError;
  }
});

test('deleteUser currently stops deletion when the account-deletion email fails', async () => {
  const passwordHash = await bcrypt.hash('CorrectPass123', 4);

  prismaMock.user.findUnique = async () => ({
    id: 'test-user-id',
    email: 'tina@example.com',
    name: 'Tina Manga',
    password: passwordHash,
    googleId: null
  });

  accountDeletedEmailShouldFail = true;

  const originalConsoleError = console.error;
  console.error = () => {};

  try {
    await assert.rejects(
      deleteUser('test-user-id', { password: 'CorrectPass123' }),
      { message: 'Email provider unavailable' }
    );

    assert.equal(stripeCancellationCalls, 1);
    assert.equal(accountDeletedEmailCalls.length, 1);
    assert.equal(deleteCalls, 0);
  } finally {
    console.error = originalConsoleError;
  }
});

// Email verification tests

test('verifyEmail rejects a missing verification token', async () => {
  const result = await verifyEmail();

  assert.equal(result.success, false);
  assert.equal(result.message, 'Verification token is required');
  assert.equal(findUniqueCalls, 0);
  assert.equal(updateCalls, 0);
});

test('verifyEmail rejects an invalid verification token', async () => {
  const result = await verifyEmail('invalid-token');

  assert.equal(result.success, false);
  assert.equal(result.message, 'Invalid or expired verification link');
  assert.equal(findUniqueCalls, 1);
  assert.equal(updateCalls, 0);
});

test('verifyEmail rejects an expired verification link', async () => {
  prismaMock.user.findUnique = async () => ({
    id: 'test-user-id',
    email: 'tina@example.com',
    emailVerified: false,
    emailVerificationExpires: new Date(Date.now() - 60000)
  });

  const result = await verifyEmail('expired-token');

  assert.equal(result.success, false);
  assert.equal(
    result.message,
    'Verification link has expired. Please request a new one.'
  );
  assert.equal(updateCalls, 0);
});

test('verifyEmail rejects an already verified email address', async () => {
  prismaMock.user.findUnique = async () => ({
    id: 'test-user-id',
    email: 'tina@example.com',
    emailVerified: true,
    emailVerificationExpires: new Date(Date.now() + 60000)
  });

  const result = await verifyEmail('used-token');

  assert.equal(result.success, false);
  assert.equal(result.message, 'Email is already verified');
  assert.equal(updateCalls, 0);
});

test('verifyEmail marks the email as verified and clears the verification token', async () => {
  const createdAt = new Date();

  prismaMock.user.findUnique = async () => ({
    id: 'test-user-id',
    email: 'tina@example.com',
    name: 'Tina Manga',
    emailVerified: false,
    emailVerificationExpires: new Date(Date.now() + 60000)
  });

  prismaMock.user.update = async (args) => {
    updateCalls += 1;
    updateArgs = args;

    return {
      id: 'test-user-id',
      email: 'tina@example.com',
      name: 'Tina Manga',
      emailVerified: true,
      createdAt
    };
  };

  const result = await verifyEmail('valid-token');

  assert.equal(result.success, true);
  assert.equal(
    result.message,
    'Email verified successfully! You can now log in.'
  );
  assert.equal(result.user.emailVerified, true);
  assert.equal(updateCalls, 1);
  assert.deepEqual(updateArgs.where, { id: 'test-user-id' });
  assert.deepEqual(updateArgs.data, {
    emailVerified: true,
    emailVerificationToken: null,
    emailVerificationExpires: null
  });
});

test('verifyEmail returns a safe error when the database update fails', async () => {
  prismaMock.user.findUnique = async () => ({
    id: 'test-user-id',
    email: 'tina@example.com',
    emailVerified: false,
    emailVerificationExpires: new Date(Date.now() + 60000)
  });

  prismaMock.user.update = async () => {
    throw new Error('Database unavailable');
  };

  const originalConsoleError = console.error;
  console.error = () => {};

  try {
    const result = await verifyEmail('valid-token');

    assert.equal(result.success, false);
    assert.equal(
      result.message,
      'Email verification failed. Please try again.'
    );
  } finally {
    console.error = originalConsoleError;
  }
});


// Resend verification email tests

test('resendVerificationEmail rejects a missing email', async () => {
  const result = await resendVerificationEmail('');

  assert.equal(result.success, false);
  assert.equal(result.message, 'Email is required');
  assert.equal(findUniqueCalls, 0);
  assert.equal(updateCalls, 0);
  assert.equal(verificationEmailCalls, 0);
});

test('resendVerificationEmail returns a generic response for an unknown email', async () => {
  let lookupArgs = null;

  prismaMock.user.findUnique = async (args) => {
    findUniqueCalls += 1;
    lookupArgs = args;
    return null;
  };

  const result = await resendVerificationEmail('TINA@EXAMPLE.COM');

  assert.equal(result.success, true);
  assert.equal(
    result.message,
    'If the email exists, a verification link has been sent.'
  );
  assert.deepEqual(lookupArgs, {
    where: { email: 'tina@example.com' }
  });
  assert.equal(updateCalls, 0);
  assert.equal(verificationEmailCalls, 0);
});

test('resendVerificationEmail rejects an already verified account', async () => {
  prismaMock.user.findUnique = async () => {
    findUniqueCalls += 1;
    return {
      id: 'test-user-id',
      email: 'tina@example.com',
      name: 'Tina Manga',
      emailVerified: true
    };
  };

  const result = await resendVerificationEmail('tina@example.com');

  assert.equal(result.success, false);
  assert.equal(result.message, 'Email is already verified');
  assert.equal(updateCalls, 0);
  assert.equal(verificationEmailCalls, 0);
});

test('resendVerificationEmail updates the token and sends a verification email', async () => {
  prismaMock.user.findUnique = async () => {
    findUniqueCalls += 1;
    return {
      id: 'test-user-id',
      email: 'tina@example.com',
      name: 'Tina Manga',
      emailVerified: false
    };
  };

  const result = await resendVerificationEmail('TINA@EXAMPLE.COM');

  assert.equal(result.success, true);
  assert.equal(
    result.message,
    'Verification email sent. Please check your inbox.'
  );
  assert.equal(findUniqueCalls, 1);
  assert.equal(updateCalls, 1);
  assert.deepEqual(updateArgs.where, { id: 'test-user-id' });
  assert.equal(typeof updateArgs.data.emailVerificationToken, 'string');
  assert.ok(updateArgs.data.emailVerificationToken.length > 0);
  assert.ok(updateArgs.data.emailVerificationExpires instanceof Date);
  assert.ok(updateArgs.data.emailVerificationExpires > new Date());
  assert.equal(verificationEmailCalls, 1);
});

test('resendVerificationEmail returns a safe error when the database update fails', async () => {
  prismaMock.user.findUnique = async () => ({
    id: 'test-user-id',
    email: 'tina@example.com',
    name: 'Tina Manga',
    emailVerified: false
  });

  prismaMock.user.update = async () => {
    updateCalls += 1;
    throw new Error('Database unavailable');
  };

  const originalConsoleError = console.error;
  console.error = () => {};

  try {
    const result = await resendVerificationEmail('tina@example.com');

    assert.equal(result.success, false);
    assert.equal(
      result.message,
      'Could not resend verification email. Please try again.'
    );
    assert.equal(updateCalls, 1);
    assert.equal(verificationEmailCalls, 0);
  } finally {
    console.error = originalConsoleError;
  }
});

test('resendVerificationEmail returns a safe error when email delivery fails', async () => {
  prismaMock.user.findUnique = async () => ({
    id: 'test-user-id',
    email: 'tina@example.com',
    name: 'Tina Manga',
    emailVerified: false
  });

  verificationEmailShouldFail = true;

  const originalConsoleError = console.error;
  console.error = () => {};

  try {
    const result = await resendVerificationEmail('tina@example.com');

    assert.equal(result.success, false);
    assert.equal(
      result.message,
      'Could not resend verification email. Please try again.'
    );
    assert.equal(updateCalls, 1);
    assert.equal(verificationEmailCalls, 1);
  } finally {
    console.error = originalConsoleError;
  }
});

// Password reset request tests

test('requestPasswordReset rejects a missing email', async () => {
  const result = await requestPasswordReset('');

  assert.equal(result.success, false);
  assert.equal(result.message, 'Email is required');
  assert.equal(findUniqueCalls, 0);
  assert.equal(updateCalls, 0);
  assert.equal(passwordResetEmailCalls, 0);
});

test('requestPasswordReset returns a generic response for an unknown email', async () => {
  let lookupArgs = null;

  prismaMock.user.findUnique = async (args) => {
    findUniqueCalls += 1;
    lookupArgs = args;
    return null;
  };

  const result = await requestPasswordReset('TINA@EXAMPLE.COM');

  assert.equal(result.success, true);
  assert.equal(
    result.message,
    'If the email exists, a password reset link has been sent.'
  );
  assert.deepEqual(lookupArgs, {
    where: { email: 'tina@example.com' }
  });
  assert.equal(updateCalls, 0);
  assert.equal(passwordResetEmailCalls, 0);
});

test('requestPasswordReset stores a reset token and sends the reset email', async () => {
  prismaMock.user.findUnique = async () => {
    findUniqueCalls += 1;
    return {
      id: 'test-user-id',
      email: 'tina@example.com',
      name: 'Tina Manga'
    };
  };

  const beforeRequest = new Date();
  const result = await requestPasswordReset('TINA@EXAMPLE.COM');

  assert.equal(result.success, true);
  assert.equal(
    result.message,
    'If the email exists, a password reset link has been sent.'
  );
  assert.equal(findUniqueCalls, 1);
  assert.equal(updateCalls, 1);
  assert.deepEqual(updateArgs.where, { id: 'test-user-id' });
  assert.equal(typeof updateArgs.data.passwordResetToken, 'string');
  assert.ok(updateArgs.data.passwordResetToken.length > 0);
  assert.ok(updateArgs.data.passwordResetExpires instanceof Date);

  const expiry = updateArgs.data.passwordResetExpires;
  assert.ok(expiry > beforeRequest);
  assert.ok(expiry <= new Date(Date.now() + 60 * 60 * 1000 + 5000));

  assert.equal(passwordResetEmailCalls, 1);
  assert.deepEqual(passwordResetEmailDetails, {
    toEmail: 'tina@example.com',
    name: 'Tina Manga',
    resetToken: updateArgs.data.passwordResetToken
  });
});

test('requestPasswordReset returns a safe error when the database update fails', async () => {
  prismaMock.user.findUnique = async () => ({
    id: 'test-user-id',
    email: 'tina@example.com',
    name: 'Tina Manga'
  });

  prismaMock.user.update = async () => {
    updateCalls += 1;
    throw new Error('Database unavailable');
  };

  const originalConsoleError = console.error;
  console.error = () => {};

  try {
    const result = await requestPasswordReset('tina@example.com');

    assert.equal(result.success, false);
    assert.equal(
      result.message,
      'Password reset request failed. Please try again.'
    );
    assert.equal(updateCalls, 1);
    assert.equal(passwordResetEmailCalls, 0);
  } finally {
    console.error = originalConsoleError;
  }
});

test('requestPasswordReset returns a safe error when reset email delivery fails', async () => {
  prismaMock.user.findUnique = async () => ({
    id: 'test-user-id',
    email: 'tina@example.com',
    name: 'Tina Manga'
  });

  passwordResetEmailShouldFail = true;

  const originalConsoleError = console.error;
  console.error = () => {};

  try {
    const result = await requestPasswordReset('tina@example.com');

    assert.equal(result.success, false);
    assert.equal(
      result.message,
      'Could not send reset email. Please try again.'
    );
    assert.equal(updateCalls, 1);
    assert.equal(passwordResetEmailCalls, 1);
  } finally {
    console.error = originalConsoleError;
  }
});

// Reset user password tests

test('resetUserPassword rejects a missing reset token', async () => {
  const result = await resetUserPassword('', 'NewStrongPass123');

  assert.equal(result.success, false);
  assert.equal(result.message, 'Reset token is required');
  assert.equal(findUniqueCalls, 0);
});

test('resetUserPassword rejects a missing new password', async () => {
  const result = await resetUserPassword('valid-reset-token', '');

  assert.equal(result.success, false);
  assert.equal(result.message, 'New password is required');
  assert.equal(findUniqueCalls, 0);
});

test('resetUserPassword rejects an invalid new password', async () => {
  const result = await resetUserPassword('valid-reset-token', 'weak');

  assert.equal(result.success, false);
  assert.equal(result.message, 'Password must be at least 8 characters long');
  assert.equal(findUniqueCalls, 0);
});

test('resetUserPassword rejects an unknown reset token', async () => {
  prismaMock.user.findUnique = async (args) => {
    findUniqueCalls += 1;
    assert.deepEqual(args, {
      where: { passwordResetToken: 'unknown-token' }
    });
    return null;
  };

  const result = await resetUserPassword('unknown-token', 'NewStrongPass123');

  assert.equal(result.success, false);
  assert.equal(result.message, 'Invalid or expired reset link');
  assert.equal(updateCalls, 0);
});

test('resetUserPassword rejects an expired reset token', async () => {
  prismaMock.user.findUnique = async () => {
    findUniqueCalls += 1;
    return {
      id: 'test-user-id',
      passwordResetExpires: new Date(Date.now() - 60_000)
    };
  };

  const result = await resetUserPassword('expired-token', 'NewStrongPass123');

  assert.equal(result.success, false);
  assert.equal(
    result.message,
    'Reset link has expired. Please request a new one.'
  );
  assert.equal(updateCalls, 0);
  assert.equal(passwordChangedEmailCalls, 0);
});

test('resetUserPassword rejects a reset token without an expiry date', async () => {
  prismaMock.user.findUnique = async () => ({
    id: 'test-user-id',
    passwordResetExpires: null
  });

  const result = await resetUserPassword('token-without-expiry', 'NewStrongPass123');

  assert.equal(result.success, false);
  assert.equal(
    result.message,
    'Reset link has expired. Please request a new one.'
  );
  assert.equal(updateCalls, 0);
});

test('resetUserPassword updates the password, clears the reset token and sends a notification', async () => {
  prismaMock.user.findUnique = async () => {
    findUniqueCalls += 1;
    return {
      id: 'test-user-id',
      email: 'tina@example.com',
      name: 'Tina Manga',
      passwordResetExpires: new Date(Date.now() + 60 * 60 * 1000)
    };
  };

  const result = await resetUserPassword('valid-reset-token', 'NewStrongPass123');

  assert.equal(result.success, true);
  assert.equal(
    result.message,
    'Password has been reset successfully. You can now log in with your new password.'
  );
  assert.equal(updateCalls, 1);
  assert.deepEqual(updateArgs.where, { id: 'test-user-id' });
  assert.equal(typeof updateArgs.data.password, 'string');
  assert.notEqual(updateArgs.data.password, 'NewStrongPass123');
  assert.equal(
    await bcrypt.compare('NewStrongPass123', updateArgs.data.password),
    true
  );
  assert.equal(updateArgs.data.passwordResetToken, null);
  assert.equal(updateArgs.data.passwordResetExpires, null);
  assert.equal(passwordChangedEmailCalls, 1);
});

test('resetUserPassword returns a safe error when the database update fails', async () => {
  prismaMock.user.findUnique = async () => ({
    id: 'test-user-id',
    email: 'tina@example.com',
    name: 'Tina Manga',
    passwordResetExpires: new Date(Date.now() + 60 * 60 * 1000)
  });

  prismaMock.user.update = async () => {
    updateCalls += 1;
    throw new Error('Database unavailable');
  };

  const originalConsoleError = console.error;
  console.error = () => {};

  try {
    const result = await resetUserPassword('valid-reset-token', 'NewStrongPass123');

    assert.equal(result.success, false);
    assert.equal(result.message, 'Password reset failed. Please try again.');
    assert.equal(updateCalls, 1);
    assert.equal(passwordChangedEmailCalls, 0);
  } finally {
    console.error = originalConsoleError;
  }
});

test('resetUserPassword returns a safe error when the password-change notification fails', async () => {
  prismaMock.user.findUnique = async () => ({
    id: 'test-user-id',
    email: 'tina@example.com',
    name: 'Tina Manga',
    passwordResetExpires: new Date(Date.now() + 60 * 60 * 1000)
  });

  passwordChangedEmailShouldFail = true;

  const originalConsoleError = console.error;
  console.error = () => {};

  try {
    const result = await resetUserPassword('valid-reset-token', 'NewStrongPass123');

    assert.equal(result.success, false);
    assert.equal(result.message, 'Password reset failed. Please try again.');
    assert.equal(updateCalls, 1);
    assert.equal(passwordChangedEmailCalls, 1);
  } finally {
    console.error = originalConsoleError;
  }
});



// Google social login tests

test('socialLoginGoogle rejects a missing ID token', async () => {
  const result = await socialLoginGoogle();

  assert.equal(result.success, false);
  assert.equal(result.message, 'Google ID token is required');
  assert.equal(googleVerificationCalls, 0);
  assert.equal(findUniqueCalls, 0);
});

test('socialLoginGoogle rejects an invalid Google token', async () => {
  googleVerificationShouldFail = true;

  const originalConsoleError = console.error;
  console.error = () => {};

  try {
    const result = await socialLoginGoogle('invalid-google-token');

    assert.equal(result.success, false);
    assert.equal(result.message, 'Invalid or expired Google token');
    assert.equal(googleVerificationCalls, 1);
    assert.equal(findUniqueCalls, 0);
  } finally {
    console.error = originalConsoleError;
  }
});

test('socialLoginGoogle rejects a profile missing required information', async () => {
  googleVerifiedEmail = null;

  const result = await socialLoginGoogle('valid-google-token');

  assert.equal(result.success, false);
  assert.equal(
    result.message,
    'Google account is missing required profile information'
  );
  assert.equal(findUniqueCalls, 0);
});

test('socialLoginGoogle rejects an unverified Google email', async () => {
  googleEmailVerified = false;

  const result = await socialLoginGoogle('valid-google-token');

  assert.equal(result.success, false);
  assert.equal(
    result.message,
    'Your Google email is not verified. Please use a verified Google account.'
  );
  assert.equal(findUniqueCalls, 0);
  assert.equal(createCalls, 0);
});

test('socialLoginGoogle signs in an existing Google-linked user', async () => {
  const existingUser = {
    id: 'google-user-id',
    email: 'tina@example.com',
    name: 'Tina Manga',
    country: 'Kenya',
    createdAt: new Date()
  };

  prismaMock.user.findUnique = async () => {
    findUniqueCalls += 1;
    return existingUser;
  };

  const result = await socialLoginGoogle('valid-google-token');

  assert.equal(result.success, true);
  assert.equal(result.message, 'Google sign-in successful');
  assert.ok(result.token);
  assert.equal(result.user.id, 'google-user-id');
  assert.equal(result.user.email, 'tina@example.com');
  assert.equal(result.profileComplete, true);
  assert.equal(findUniqueCalls, 1);
  assert.equal(updateCalls, 0);
  assert.equal(createCalls, 0);
});

test('socialLoginGoogle links Google to an existing account with the same email', async () => {
  const existingUser = {
    id: 'existing-user-id',
    email: 'tina@example.com',
    name: 'Tina Manga',
    country: null
  };

  let lookupCount = 0;

  prismaMock.user.findUnique = async () => {
    lookupCount += 1;
    findUniqueCalls += 1;
    return lookupCount === 1 ? null : existingUser;
  };

  const result = await socialLoginGoogle('valid-google-token');

  assert.equal(result.success, true);
  assert.equal(result.user.id, 'test-user-id');
  assert.equal(result.profileComplete, true);
  assert.equal(findUniqueCalls, 2);
  assert.equal(updateCalls, 1);
  assert.equal(updateArgs.where.id, 'existing-user-id');
  assert.equal(updateArgs.data.googleId, 'google-user-123');
  assert.equal(updateArgs.data.emailVerified, true);
  assert.equal(createCalls, 0);
});

test('socialLoginGoogle creates a new account when no matching account exists', async () => {
  googleVerifiedEmail = 'TINA@EXAMPLE.COM';

  const result = await socialLoginGoogle('valid-google-token');

  assert.equal(result.success, true);
  assert.equal(result.message, 'Google sign-in successful');
  assert.ok(result.token);
  assert.equal(result.user.email, 'tina@example.com');
  assert.equal(result.user.name, 'Tina Manga');
  assert.equal(result.profileComplete, false);
  assert.equal(findUniqueCalls, 2);
  assert.equal(createCalls, 1);
  assert.equal(updateCalls, 0);
});

test('socialLoginGoogle returns a safe error when the database lookup fails', async () => {
  prismaMock.user.findUnique = async () => {
    findUniqueCalls += 1;
    throw new Error('Database unavailable');
  };

  const originalConsoleError = console.error;
  console.error = () => {};

  try {
    const result = await socialLoginGoogle('valid-google-token');

    assert.equal(result.success, false);
    assert.equal(
      result.message,
      'Google sign-in failed. Please try again.'
    );
    assert.equal(findUniqueCalls, 1);
  } finally {
    console.error = originalConsoleError;
  }
});
