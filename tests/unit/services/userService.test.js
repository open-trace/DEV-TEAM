const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const prismaMock = {
  user: {
    findUnique: async () => null,
    update: async ({ data }) => data,
  },
};

class PrismaClientMock {
  constructor() {
    this.user = prismaMock.user;
  }
}

const originalLoad = Module._load;

Module._load = function (request, parent, isMain) {
  if (
    request === '@prisma/client' &&
    parent &&
    parent.filename &&
    parent.filename.endsWith('/src/services/userService.js')
  ) {
    return { PrismaClient: PrismaClientMock };
  }

  return originalLoad.call(this, request, parent, isMain);
};

const userService = require('../../../src/services/userService');
Module._load = originalLoad;

const {
  defaultSettings,
  onboardingSelect,
  getUserSettings,
  updateUserSettings,
  setUserCountry,
  getUserProfile,
  completeOnboarding,
} = userService;

const {
  REQUIRED_ACKNOWLEDGEMENTS,
  MAX_ORGANIZATION_LENGTH,
  MAX_INTENDED_USAGE_LENGTH,
  MIN_INTENDED_USAGE_LENGTH,
} = require('../../../src/utils/onboardingOptions');

const validAcknowledgements = Object.fromEntries(
  Object.keys(REQUIRED_ACKNOWLEDGEMENTS).map((key) => [key, true]),
);

const validOnboardingData = {
  organization: 'OpenTrace Africa',
  profession: 'Farmer',
  intendedUsage: 'I will use this platform to understand agricultural market trends.',
  acknowledgements: validAcknowledgements,
};

const sampleUser = {
  id: 'user-1',
  email: 'user@example.com',
  name: 'Test User',
  country: 'Kenya',
  organization: 'OpenTrace Africa',
  profession: 'Farmer',
  intendedUsage: validOnboardingData.intendedUsage,
  termsAcceptedAt: new Date('2026-01-01T00:00:00.000Z'),
  acknowledgements: validAcknowledgements,
};

function resetMocks() {
  prismaMock.user.findUnique = async () => null;
  prismaMock.user.update = async ({ data }) => ({
    id: 'user-1',
    ...data,
  });
}

test.beforeEach(resetMocks);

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
// Exported configuration
// -----------------------------------------------------------------------------

test('exports the expected default settings', () => {
  assert.deepEqual(defaultSettings, {
    theme: 'light',
    notifications: true,
    chatHistoryEnabled: true,
    language: 'en',
    modelTemperature: 0.7,
    exportFormat: 'json',
  });
});

test('exports the expected onboarding profile selection', () => {
  assert.deepEqual(onboardingSelect, {
    id: true,
    email: true,
    name: true,
    country: true,
    organization: true,
    profession: true,
    intendedUsage: true,
    termsAcceptedAt: true,
    acknowledgements: true,
  });
});

// -----------------------------------------------------------------------------
// getUserSettings
// -----------------------------------------------------------------------------

test('getUserSettings returns User not found when the user does not exist', async () => {
  prismaMock.user.findUnique = async () => null;

  const result = await getUserSettings('missing-user');

  assert.deepEqual(result, {
    success: false,
    message: 'User not found',
  });
});

test('getUserSettings retrieves existing settings without updating them', async () => {
  const settings = {
    theme: 'dark',
    notifications: false,
    language: 'fr',
  };
  let updateCalled = false;

  prismaMock.user.findUnique = async (args) => {
    assert.deepEqual(args, {
      where: { id: 'user-1' },
      select: { id: true, settings: true },
    });
    return { id: 'user-1', settings };
  };

  prismaMock.user.update = async () => {
    updateCalled = true;
  };

  const result = await getUserSettings('user-1');

  assert.deepEqual(result, { success: true, settings });
  assert.equal(updateCalled, false);
});

test('getUserSettings initializes null settings with defaults', async () => {
  let updateArgs;

  prismaMock.user.findUnique = async () => ({
    id: 'user-1',
    settings: null,
  });

  prismaMock.user.update = async (args) => {
    updateArgs = args;
    return { settings: args.data.settings };
  };

  const result = await getUserSettings('user-1');

  assert.deepEqual(updateArgs, {
    where: { id: 'user-1' },
    data: { settings: defaultSettings },
    select: { settings: true },
  });
  assert.deepEqual(result, {
    success: true,
    settings: defaultSettings,
  });
});

test('getUserSettings returns a safe error when user lookup fails', async () => {
  prismaMock.user.findUnique = async () => {
    throw new Error('Database unavailable');
  };

  const result = await withMutedConsoleError(() =>
    getUserSettings('user-1'),
  );

  assert.deepEqual(result, {
    success: false,
    message: 'Failed to retrieve settings',
  });
});

test('getUserSettings returns a safe error when default settings cannot be saved', async () => {
  prismaMock.user.findUnique = async () => ({
    id: 'user-1',
    settings: null,
  });
  prismaMock.user.update = async () => {
    throw new Error('Database write failed');
  };

  const result = await withMutedConsoleError(() =>
    getUserSettings('user-1'),
  );

  assert.deepEqual(result, {
    success: false,
    message: 'Failed to retrieve settings',
  });
});

// -----------------------------------------------------------------------------
// updateUserSettings
// -----------------------------------------------------------------------------

test('updateUserSettings returns User not found for an unknown user', async () => {
  prismaMock.user.findUnique = async () => null;

  const result = await updateUserSettings('missing-user', {
    theme: 'dark',
  });

  assert.deepEqual(result, {
    success: false,
    message: 'User not found',
  });
});

test('updateUserSettings merges updates with existing settings', async () => {
  const currentSettings = {
    theme: 'light',
    notifications: true,
    language: 'en',
    exportFormat: 'json',
  };
  let updateArgs;

  prismaMock.user.findUnique = async () => ({
    settings: currentSettings,
  });
  prismaMock.user.update = async (args) => {
    updateArgs = args;
    return {
      id: 'user-1',
      settings: args.data.settings,
    };
  };

  const result = await updateUserSettings('user-1', {
    theme: 'dark',
    notifications: false,
  });

  assert.deepEqual(updateArgs.where, { id: 'user-1' });
  assert.deepEqual(updateArgs.data.settings, {
    theme: 'dark',
    notifications: false,
    language: 'en',
    exportFormat: 'json',
  });
  assert.deepEqual(result, {
    success: true,
    message: 'Settings updated successfully',
    settings: updateArgs.data.settings,
  });
});

test('updateUserSettings supports users whose current settings are null', async () => {
  let savedSettings;

  prismaMock.user.findUnique = async () => ({ settings: null });
  prismaMock.user.update = async ({ data }) => {
    savedSettings = data.settings;
    return { settings: savedSettings };
  };

  const result = await updateUserSettings('user-1', {
    theme: 'dark',
  });

  assert.deepEqual(savedSettings, { theme: 'dark' });
  assert.equal(result.success, true);
});

test('updateUserSettings accepts an empty update object', async () => {
  let savedSettings;

  prismaMock.user.findUnique = async () => ({ settings: null });
  prismaMock.user.update = async ({ data }) => {
    savedSettings = data.settings;
    return { settings: savedSettings };
  };

  const result = await updateUserSettings('user-1', {});

  assert.deepEqual(savedSettings, {});
  assert.equal(result.success, true);
});

test('updateUserSettings rejects an unsupported theme', async () => {
  prismaMock.user.findUnique = async () => ({ settings: null });

  const result = await updateUserSettings('user-1', {
    theme: 'system',
  });

  assert.deepEqual(result, {
    success: false,
    message: 'Invalid theme value. Must be light or dark',
  });
});

test('updateUserSettings accepts both supported themes', async () => {
  prismaMock.user.findUnique = async () => ({ settings: null });

  for (const theme of ['light', 'dark']) {
    const result = await updateUserSettings('user-1', { theme });
    assert.equal(result.success, true);
  }
});

test('updateUserSettings rejects non-boolean notifications', async () => {
  prismaMock.user.findUnique = async () => ({ settings: null });

  const result = await updateUserSettings('user-1', {
    notifications: 'true',
  });

  assert.deepEqual(result, {
    success: false,
    message: 'notifications must be true or false',
  });
});

test('updateUserSettings accepts both notification boolean values', async () => {
  prismaMock.user.findUnique = async () => ({ settings: null });

  for (const notifications of [true, false]) {
    const result = await updateUserSettings('user-1', {
      notifications,
    });
    assert.equal(result.success, true);
  }
});

test('updateUserSettings rejects non-boolean chatHistoryEnabled', async () => {
  prismaMock.user.findUnique = async () => ({ settings: null });

  const result = await updateUserSettings('user-1', {
    chatHistoryEnabled: 1,
  });

  assert.deepEqual(result, {
    success: false,
    message: 'chatHistoryEnabled must be true or false',
  });
});

test('updateUserSettings accepts both chatHistoryEnabled boolean values', async () => {
  prismaMock.user.findUnique = async () => ({ settings: null });

  for (const chatHistoryEnabled of [true, false]) {
    const result = await updateUserSettings('user-1', {
      chatHistoryEnabled,
    });
    assert.equal(result.success, true);
  }
});

test('updateUserSettings rejects unsupported languages', async () => {
  prismaMock.user.findUnique = async () => ({ settings: null });

  const result = await updateUserSettings('user-1', {
    language: 'sw',
  });

  assert.deepEqual(result, {
    success: false,
    message: 'Invalid language. Supported: en, es, fr, de, pt, zh',
  });
});

test('updateUserSettings accepts every supported language', async () => {
  prismaMock.user.findUnique = async () => ({ settings: null });

  for (const language of ['en', 'es', 'fr', 'de', 'pt', 'zh']) {
    const result = await updateUserSettings('user-1', { language });
    assert.equal(result.success, true);
  }
});

test('updateUserSettings rejects a non-numeric model temperature', async () => {
  prismaMock.user.findUnique = async () => ({ settings: null });

  const result = await updateUserSettings('user-1', {
    modelTemperature: 'not-a-number',
  });

  assert.deepEqual(result, {
    success: false,
    message: 'modelTemperature must be a number between 0 and 1',
  });
});

test('updateUserSettings rejects model temperatures below zero', async () => {
  prismaMock.user.findUnique = async () => ({ settings: null });

  const result = await updateUserSettings('user-1', {
    modelTemperature: -0.01,
  });

  assert.equal(result.success, false);
  assert.match(result.message, /between 0 and 1/);
});

test('updateUserSettings rejects model temperatures above one', async () => {
  prismaMock.user.findUnique = async () => ({ settings: null });

  const result = await updateUserSettings('user-1', {
    modelTemperature: 1.01,
  });

  assert.equal(result.success, false);
  assert.match(result.message, /between 0 and 1/);
});

test('updateUserSettings accepts zero and one as temperature boundaries', async () => {
  prismaMock.user.findUnique = async () => ({ settings: null });

  for (const modelTemperature of [0, 1]) {
    const result = await updateUserSettings('user-1', {
      modelTemperature,
    });
    assert.equal(result.success, true);
    assert.equal(result.settings.modelTemperature, modelTemperature);
  }
});

test('updateUserSettings converts numeric temperature strings to numbers', async () => {
  prismaMock.user.findUnique = async () => ({ settings: null });

  const result = await updateUserSettings('user-1', {
    modelTemperature: '0.45',
  });

  assert.equal(result.success, true);
  assert.equal(result.settings.modelTemperature, 0.45);
  assert.equal(typeof result.settings.modelTemperature, 'number');
});

test('updateUserSettings rejects unsupported export formats', async () => {
  prismaMock.user.findUnique = async () => ({ settings: null });

  const result = await updateUserSettings('user-1', {
    exportFormat: 'xml',
  });

  assert.deepEqual(result, {
    success: false,
    message: 'Invalid exportFormat. Must be json, pdf, or csv',
  });
});

test('updateUserSettings accepts all supported export formats', async () => {
  prismaMock.user.findUnique = async () => ({ settings: null });

  for (const exportFormat of ['json', 'pdf', 'csv']) {
    const result = await updateUserSettings('user-1', {
      exportFormat,
    });
    assert.equal(result.success, true);
  }
});

test('updateUserSettings returns a safe error when user lookup fails', async () => {
  prismaMock.user.findUnique = async () => {
    throw new Error('Database unavailable');
  };

  const result = await withMutedConsoleError(() =>
    updateUserSettings('user-1', { theme: 'dark' }),
  );

  assert.deepEqual(result, {
    success: false,
    message: 'Failed to update settings',
  });
});

test('updateUserSettings returns a safe error when saving settings fails', async () => {
  prismaMock.user.findUnique = async () => ({ settings: null });
  prismaMock.user.update = async () => {
    throw new Error('Database write failed');
  };

  const result = await withMutedConsoleError(() =>
    updateUserSettings('user-1', { theme: 'dark' }),
  );

  assert.deepEqual(result, {
    success: false,
    message: 'Failed to update settings',
  });
});

// -----------------------------------------------------------------------------
// setUserCountry
// -----------------------------------------------------------------------------

test('setUserCountry rejects a missing country', async () => {
  const result = await setUserCountry('user-1', undefined);

  assert.deepEqual(result, {
    success: false,
    message: 'A valid country is required',
  });
});

test('setUserCountry rejects a blank country', async () => {
  const result = await setUserCountry('user-1', '   ');

  assert.deepEqual(result, {
    success: false,
    message: 'A valid country is required',
  });
});

test('setUserCountry rejects an unrecognized country', async () => {
  const result = await setUserCountry('user-1', 'Atlantis');

  assert.deepEqual(result, {
    success: false,
    message: 'A valid country is required',
  });
});

test('setUserCountry rejects a non-string country', async () => {
  const result = await setUserCountry('user-1', 123);

  assert.deepEqual(result, {
    success: false,
    message: 'A valid country is required',
  });
});

test('setUserCountry returns User not found for an unknown user', async () => {
  prismaMock.user.findUnique = async () => null;

  const result = await setUserCountry('missing-user', 'Kenya');

  assert.deepEqual(result, {
    success: false,
    message: 'User not found',
  });
});

test('setUserCountry refuses to overwrite an existing country', async () => {
  let updateCalled = false;

  prismaMock.user.findUnique = async () => ({
    id: 'user-1',
    country: 'Kenya',
  });
  prismaMock.user.update = async () => {
    updateCalled = true;
  };

  const result = await setUserCountry('user-1', 'Uganda');

  assert.deepEqual(result, {
    success: false,
    message: 'Country is already set and cannot be changed',
  });
  assert.equal(updateCalled, false);
});

test('setUserCountry normalizes country names and saves the canonical country', async () => {
  let updateArgs;

  prismaMock.user.findUnique = async () => ({
    id: 'user-1',
    country: null,
  });
  prismaMock.user.update = async (args) => {
    updateArgs = args;
    return {
      id: 'user-1',
      email: 'user@example.com',
      name: 'Test User',
      country: args.data.country,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    };
  };

  const result = await setUserCountry('user-1', ' kenya ');

  assert.deepEqual(updateArgs.where, { id: 'user-1' });
  assert.equal(updateArgs.data.country, 'Kenya');
  assert.deepEqual(updateArgs.select, {
    id: true,
    email: true,
    name: true,
    country: true,
    createdAt: true,
  });
  assert.equal(result.success, true);
  assert.equal(result.message, 'Country set successfully');
  assert.equal(result.user.country, 'Kenya');
});

test('setUserCountry accepts an ISO country code', async () => {
  prismaMock.user.findUnique = async () => ({
    id: 'user-1',
    country: null,
  });
  prismaMock.user.update = async ({ data }) => ({
    id: 'user-1',
    ...data,
  });

  const result = await setUserCountry('user-1', 'KE');

  assert.equal(result.success, true);
  assert.equal(result.user.country, 'Kenya');
});

test('setUserCountry returns a safe error when user lookup fails', async () => {
  prismaMock.user.findUnique = async () => {
    throw new Error('Database unavailable');
  };

  const result = await withMutedConsoleError(() =>
    setUserCountry('user-1', 'Kenya'),
  );

  assert.deepEqual(result, {
    success: false,
    message: 'Failed to set country',
  });
});

test('setUserCountry returns a safe error when country update fails', async () => {
  prismaMock.user.findUnique = async () => ({
    id: 'user-1',
    country: null,
  });
  prismaMock.user.update = async () => {
    throw new Error('Database write failed');
  };

  const result = await withMutedConsoleError(() =>
    setUserCountry('user-1', 'Kenya'),
  );

  assert.deepEqual(result, {
    success: false,
    message: 'Failed to set country',
  });
});

// -----------------------------------------------------------------------------
// getUserProfile
// -----------------------------------------------------------------------------

test('getUserProfile returns User not found for an unknown user', async () => {
  prismaMock.user.findUnique = async () => null;

  const result = await getUserProfile('missing-user');

  assert.deepEqual(result, {
    success: false,
    message: 'User not found',
  });
});

test('getUserProfile returns the full onboarding profile', async () => {
  let findArgs;

  prismaMock.user.findUnique = async (args) => {
    findArgs = args;
    return sampleUser;
  };

  const result = await getUserProfile('user-1');

  assert.deepEqual(findArgs, {
    where: { id: 'user-1' },
    select: { ...onboardingSelect, provider: true },
  });
  assert.deepEqual(result, {
    success: true,
    user: { ...sampleUser, isGuest: false },
  });
});

test('getUserProfile returns a safe error when database lookup fails', async () => {
  prismaMock.user.findUnique = async () => {
    throw new Error('Database unavailable');
  };

  const result = await withMutedConsoleError(() =>
    getUserProfile('user-1'),
  );

  assert.deepEqual(result, {
    success: false,
    message: 'Failed to retrieve profile',
  });
});

// -----------------------------------------------------------------------------
// completeOnboarding
// -----------------------------------------------------------------------------

test('completeOnboarding rejects a missing profession', async () => {
  const result = await completeOnboarding('user-1', {
    ...validOnboardingData,
    profession: undefined,
  });

  assert.deepEqual(result, {
    success: false,
    message: 'A valid role / profession is required',
  });
});

test('completeOnboarding rejects an unsupported profession', async () => {
  const result = await completeOnboarding('user-1', {
    ...validOnboardingData,
    profession: 'Chief Wizard',
  });

  assert.equal(result.success, false);
  assert.equal(result.message, 'A valid role / profession is required');
});

test('completeOnboarding accepts the role alias when profession is absent', async () => {
  let updateArgs;

  prismaMock.user.findUnique = async () => ({
    id: 'user-1',
    termsAcceptedAt: null,
  });
  prismaMock.user.update = async (args) => {
    updateArgs = args;
    return { id: 'user-1', ...args.data };
  };

  const result = await completeOnboarding('user-1', {
    organization: 'OpenTrace',
    role: '  farmer ',
    intendedUsage: validOnboardingData.intendedUsage,
    acknowledgements: validAcknowledgements,
  });

  assert.equal(result.success, true);
  assert.equal(updateArgs.data.profession, 'Farmer');
});

test('completeOnboarding prefers profession when both profession and role are supplied', async () => {
  let updateArgs;

  prismaMock.user.findUnique = async () => ({
    id: 'user-1',
    termsAcceptedAt: null,
  });
  prismaMock.user.update = async (args) => {
    updateArgs = args;
    return { id: 'user-1', ...args.data };
  };

  const result = await completeOnboarding('user-1', {
    ...validOnboardingData,
    profession: 'Researcher / Academic',
    role: 'Farmer',
  });

  assert.equal(result.success, true);
  assert.equal(updateArgs.data.profession, 'Researcher / Academic');
});

test('completeOnboarding normalizes profession case and whitespace', async () => {
  let updateArgs;

  prismaMock.user.findUnique = async () => ({
    id: 'user-1',
    termsAcceptedAt: null,
  });
  prismaMock.user.update = async (args) => {
    updateArgs = args;
    return { id: 'user-1', ...args.data };
  };

  const result = await completeOnboarding('user-1', {
    ...validOnboardingData,
    profession: '  ngo  /  development practitioner ',
  });

  assert.equal(result.success, true);
  assert.equal(updateArgs.data.profession, 'NGO / Development Practitioner');
});

test('completeOnboarding rejects missing intended usage', async () => {
  const result = await completeOnboarding('user-1', {
    ...validOnboardingData,
    intendedUsage: undefined,
  });

  assert.deepEqual(result, {
    success: false,
    message: 'Intended usage is required',
  });
});

test('completeOnboarding rejects blank intended usage', async () => {
  const result = await completeOnboarding('user-1', {
    ...validOnboardingData,
    intendedUsage: '    ',
  });

  assert.equal(result.success, false);
  assert.equal(result.message, 'Intended usage is required');
});

test('completeOnboarding rejects non-string intended usage', async () => {
  const result = await completeOnboarding('user-1', {
    ...validOnboardingData,
    intendedUsage: 123,
  });

  assert.equal(result.success, false);
  assert.equal(result.message, 'Intended usage is required');
});

test('completeOnboarding rejects intended usage shorter than the minimum', async () => {
  const result = await completeOnboarding('user-1', {
    ...validOnboardingData,
    intendedUsage: 'Short',
  });

  assert.equal(result.success, false);
  assert.match(result.message, /at least/);
});

test('completeOnboarding accepts intended usage at the minimum length', async () => {
  let updateArgs;
  const intendedUsage = '1234567890';

  prismaMock.user.findUnique = async () => ({
    id: 'user-1',
    termsAcceptedAt: null,
  });
  prismaMock.user.update = async (args) => {
    updateArgs = args;
    return { id: 'user-1', ...args.data };
  };

  const result = await completeOnboarding('user-1', {
    ...validOnboardingData,
    intendedUsage,
  });

  assert.equal(result.success, true);
  assert.equal(updateArgs.data.intendedUsage, intendedUsage);
});

test('completeOnboarding rejects intended usage longer than the maximum', async () => {
  const result = await completeOnboarding('user-1', {
    ...validOnboardingData,
    intendedUsage: 'x'.repeat(MAX_INTENDED_USAGE_LENGTH + 1),
  });

  assert.equal(result.success, false);
  assert.match(result.message, /2000 characters or fewer/);
});

test('completeOnboarding accepts intended usage at the maximum length', async () => {
  let updateArgs;
  const intendedUsage = 'x'.repeat(MAX_INTENDED_USAGE_LENGTH);

  prismaMock.user.findUnique = async () => ({
    id: 'user-1',
    termsAcceptedAt: null,
  });
  prismaMock.user.update = async (args) => {
    updateArgs = args;
    return { id: 'user-1', ...args.data };
  };

  const result = await completeOnboarding('user-1', {
    ...validOnboardingData,
    intendedUsage,
  });

  assert.equal(result.success, true);
  assert.equal(updateArgs.data.intendedUsage.length, MAX_INTENDED_USAGE_LENGTH);
});

test('completeOnboarding rejects a non-string organization', async () => {
  const result = await completeOnboarding('user-1', {
    ...validOnboardingData,
    organization: 123,
  });

  assert.deepEqual(result, {
    success: false,
    message: 'Organization must be text',
  });
});

test('completeOnboarding rejects an organization longer than the maximum', async () => {
  const result = await completeOnboarding('user-1', {
    ...validOnboardingData,
    organization: 'x'.repeat(MAX_ORGANIZATION_LENGTH + 1),
  });

  assert.equal(result.success, false);
  assert.match(result.message, /191 characters or fewer/);
});

test('completeOnboarding accepts an organization at the maximum length', async () => {
  let updateArgs;

  prismaMock.user.findUnique = async () => ({
    id: 'user-1',
    termsAcceptedAt: null,
  });
  prismaMock.user.update = async (args) => {
    updateArgs = args;
    return { id: 'user-1', ...args.data };
  };

  const result = await completeOnboarding('user-1', {
    ...validOnboardingData,
    organization: 'x'.repeat(MAX_ORGANIZATION_LENGTH),
  });

  assert.equal(result.success, true);
  assert.equal(
    updateArgs.data.organization.length,
    MAX_ORGANIZATION_LENGTH,
  );
});

test('completeOnboarding treats an omitted organization as optional', async () => {
  let updateArgs;

  prismaMock.user.findUnique = async () => ({
    id: 'user-1',
    termsAcceptedAt: null,
  });
  prismaMock.user.update = async (args) => {
    updateArgs = args;
    return { id: 'user-1', ...args.data };
  };

  const data = { ...validOnboardingData };
  delete data.organization;

  const result = await completeOnboarding('user-1', data);

  assert.equal(result.success, true);
  assert.equal(updateArgs.data.organization, null);
});

test('completeOnboarding trims organization and stores blank organization as null', async () => {
  let updateArgs;

  prismaMock.user.findUnique = async () => ({
    id: 'user-1',
    termsAcceptedAt: null,
  });
  prismaMock.user.update = async (args) => {
    updateArgs = args;
    return { id: 'user-1', ...args.data };
  };

  const result = await completeOnboarding('user-1', {
    ...validOnboardingData,
    organization: '   ',
  });

  assert.equal(result.success, true);
  assert.equal(updateArgs.data.organization, null);
});

test('completeOnboarding rejects missing acknowledgements', async () => {
  const result = await completeOnboarding('user-1', {
    ...validOnboardingData,
    acknowledgements: undefined,
  });

  assert.deepEqual(result, {
    success: false,
    message: 'All required acknowledgements must be accepted',
    missing: Object.keys(REQUIRED_ACKNOWLEDGEMENTS),
  });
});

test('completeOnboarding rejects an array of acknowledgements', async () => {
  const result = await completeOnboarding('user-1', {
    ...validOnboardingData,
    acknowledgements: [],
  });

  assert.equal(result.success, false);
  assert.deepEqual(result.missing, Object.keys(REQUIRED_ACKNOWLEDGEMENTS));
});

test('completeOnboarding rejects acknowledgements that are not explicitly true', async () => {
  const result = await completeOnboarding('user-1', {
    ...validOnboardingData,
    acknowledgements: {
      privacyPolicy: true,
      termsOfUse: 'true',
      knowledgeCentre: false,
    },
  });

  assert.deepEqual(result, {
    success: false,
    message: 'All required acknowledgements must be accepted',
    missing: ['termsOfUse', 'knowledgeCentre'],
  });
});

test('completeOnboarding reports every missing acknowledgement', async () => {
  const result = await completeOnboarding('user-1', {
    ...validOnboardingData,
    acknowledgements: {},
  });

  assert.deepEqual(result.missing, Object.keys(REQUIRED_ACKNOWLEDGEMENTS));
});

test('completeOnboarding returns User not found after validating input', async () => {
  prismaMock.user.findUnique = async () => null;

  const result = await completeOnboarding('missing-user', validOnboardingData);

  assert.deepEqual(result, {
    success: false,
    message: 'User not found',
  });
});

test('completeOnboarding saves normalized fields and server-defined acknowledgement flags', async () => {
  let findArgs;
  let updateArgs;

  prismaMock.user.findUnique = async (args) => {
    findArgs = args;
    return {
      id: 'user-1',
      termsAcceptedAt: null,
    };
  };
  prismaMock.user.update = async (args) => {
    updateArgs = args;
    return {
      ...sampleUser,
      ...args.data,
    };
  };

  const result = await completeOnboarding('user-1', {
    ...validOnboardingData,
    organization: '  OpenTrace Africa  ',
    profession: ' farmer ',
    intendedUsage: `  ${validOnboardingData.intendedUsage}  `,
    acknowledgements: {
      ...validAcknowledgements,
      unexpectedClientKey: true,
    },
  });

  assert.deepEqual(findArgs, {
    where: { id: 'user-1' },
    select: { id: true, termsAcceptedAt: true },
  });
  assert.deepEqual(updateArgs.where, { id: 'user-1' });
  assert.deepEqual(updateArgs.data.acknowledgements, validAcknowledgements);
  assert.equal(
    Object.hasOwn(updateArgs.data.acknowledgements, 'unexpectedClientKey'),
    false,
  );
  assert.equal(updateArgs.data.organization, 'OpenTrace Africa');
  assert.equal(updateArgs.data.profession, 'Farmer');
  assert.equal(
    updateArgs.data.intendedUsage,
    validOnboardingData.intendedUsage,
  );
  assert.ok(updateArgs.data.termsAcceptedAt instanceof Date);
  assert.deepEqual(updateArgs.select, onboardingSelect);
  assert.equal(result.success, true);
  assert.equal(result.message, 'Onboarding completed successfully');
});

test('completeOnboarding preserves the original terms acceptance timestamp on resubmission', async () => {
  const originalTimestamp = new Date('2025-06-15T10:30:00.000Z');
  let updateArgs;

  prismaMock.user.findUnique = async () => ({
    id: 'user-1',
    termsAcceptedAt: originalTimestamp,
  });
  prismaMock.user.update = async (args) => {
    updateArgs = args;
    return {
      ...sampleUser,
      ...args.data,
    };
  };

  const result = await completeOnboarding('user-1', validOnboardingData);

  assert.equal(result.success, true);
  assert.strictEqual(updateArgs.data.termsAcceptedAt, originalTimestamp);
});

test('completeOnboarding returns a safe error when the initial user lookup fails', async () => {
  prismaMock.user.findUnique = async () => {
    throw new Error('Database unavailable');
  };

  const result = await withMutedConsoleError(() =>
    completeOnboarding('user-1', validOnboardingData),
  );

  assert.deepEqual(result, {
    success: false,
    message: 'Failed to complete onboarding',
  });
});

test('completeOnboarding returns a safe error when saving onboarding fails', async () => {
  prismaMock.user.findUnique = async () => ({
    id: 'user-1',
    termsAcceptedAt: null,
  });
  prismaMock.user.update = async () => {
    throw new Error('Database write failed');
  };

  const result = await withMutedConsoleError(() =>
    completeOnboarding('user-1', validOnboardingData),
  );

  assert.deepEqual(result, {
    success: false,
    message: 'Failed to complete onboarding',
  });
});
