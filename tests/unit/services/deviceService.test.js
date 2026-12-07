// Unit tests for the device service.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const Module = require('node:module');

const prismaMock = {
  loginDevice: {
    findUnique: async () => null,
    count: async () => 0,
    create: async () => ({}),
    update: async () => ({})
  }
};

let emailCalls = [];
let emailError = null;

const originalLoad = Module._load;

Module._load = function (request, parent, isMain) {
  if (parent?.filename?.endsWith('/src/services/deviceService.js')) {
    if (request === '../utils/prismaClient') {
      return prismaMock;
    }

    if (request === './emailService') {
      return {
        sendNewDeviceLoginEmail: async (payload) => {
          emailCalls.push(payload);

          if (emailError) {
            throw emailError;
          }
        }
      };
    }
  }

  return originalLoad.call(this, request, parent, isMain);
};

const deviceService = require('../../../src/services/deviceService');

Module._load = originalLoad;

const {
  buildDeviceKey,
  describeDevice,
  getClientIp,
  recordLoginDevice
} = deviceService;

const makeRequest = ({
  userAgent = 'Mozilla/5.0 Chrome/120.0 Windows',
  deviceId,
  ip = '192.0.2.10'
} = {}) => ({
  headers: {
    ...(userAgent !== undefined ? { 'user-agent': userAgent } : {}),
    ...(deviceId !== undefined ? { 'x-device-id': deviceId } : {})
  },
  ip
});

const makeUser = (overrides = {}) => ({
  id: 'user-123',
  email: 'user@example.com',
  name: 'Test User',
  ...overrides
});

test.beforeEach(() => {
  prismaMock.loginDevice.findUnique = async () => null;
  prismaMock.loginDevice.count = async () => 0;
  prismaMock.loginDevice.create = async () => ({});
  prismaMock.loginDevice.update = async () => ({});

  emailCalls = [];
  emailError = null;
});

test('buildDeviceKey returns a SHA-256 hash of the device ID when supplied', () => {
  const result = buildDeviceKey('Chrome/120', 'device-123');
  const expected = crypto
    .createHash('sha256')
    .update('device-123')
    .digest('hex');

  assert.equal(result, expected);
});

test('buildDeviceKey prefers the device ID over the user agent', () => {
  assert.equal(
    buildDeviceKey('Chrome/120', 'stable-device-id'),
    buildDeviceKey('Firefox/100', 'stable-device-id')
  );
});

test('buildDeviceKey uses the user agent when no device ID is supplied', () => {
  const result = buildDeviceKey('Firefox/120', null);
  const expected = crypto
    .createHash('sha256')
    .update('Firefox/120')
    .digest('hex');

  assert.equal(result, expected);
});

test('buildDeviceKey uses the fallback when both identifiers are missing', () => {
  const expected = crypto
    .createHash('sha256')
    .update('unknown-device')
    .digest('hex');

  assert.equal(buildDeviceKey(null, null), expected);
  assert.equal(buildDeviceKey(undefined, undefined), expected);
});

test('buildDeviceKey returns a 64-character hexadecimal hash', () => {
  const result = buildDeviceKey('Chrome/120', 'device-123');

  assert.match(result, /^[a-f0-9]{64}$/);
});

test('describeDevice returns Unknown device for a missing user agent', () => {
  assert.equal(describeDevice(null), 'Unknown device');
  assert.equal(describeDevice(undefined), 'Unknown device');
  assert.equal(describeDevice(''), 'Unknown device');
});

test('describeDevice identifies Edge before Chrome', () => {
  assert.equal(
    describeDevice('Mozilla/5.0 Chrome/120.0 Edg/120.0 Windows'),
    'Edge on Windows'
  );
});

test('describeDevice identifies Opera before Chrome', () => {
  assert.equal(
    describeDevice('Mozilla/5.0 Chrome/120.0 OPR/106.0 Windows'),
    'Opera on Windows'
  );
});

test('describeDevice identifies Firefox', () => {
  assert.equal(
    describeDevice('Mozilla/5.0 Firefox/120.0 Linux'),
    'Firefox on Linux'
  );
});

test('describeDevice identifies Chrome before Safari', () => {
  assert.equal(
    describeDevice('Mozilla/5.0 Chrome/120.0 Safari/537.36 Windows'),
    'Chrome on Windows'
  );
});

test('describeDevice identifies Safari', () => {
  assert.equal(
    describeDevice('Mozilla/5.0 Version/17.0 Safari/605.1.15 Mac OS X'),
    'Safari on Mac'
  );
});

test('describeDevice identifies Android', () => {
  assert.equal(
    describeDevice('Mozilla/5.0 Chrome/120.0 Android'),
    'Chrome on Android'
  );
});

test('describeDevice identifies iPhone', () => {
  assert.equal(
    describeDevice('Mozilla/5.0 Safari/605.1.15 iPhone'),
    'Safari on iPhone'
  );
});

test('describeDevice identifies iPad', () => {
  assert.equal(
    describeDevice('Mozilla/5.0 Safari/605.1.15 iPad'),
    'Safari on iPad'
  );
});

test('describeDevice identifies Linux', () => {
  assert.equal(describeDevice('Linux'), 'Linux');
});

test('describeDevice returns the browser when the operating system is unknown', () => {
  assert.equal(
    describeDevice('Mozilla/5.0 Firefox/120.0'),
    'Firefox'
  );
});

test('describeDevice returns the operating system when the browser is unknown', () => {
  assert.equal(describeDevice('Windows NT 10.0'), 'Windows');
});

test('describeDevice falls back to the user agent when nothing is recognized', () => {
  assert.equal(
    describeDevice('CustomBrowser CustomOperatingSystem'),
    'CustomBrowser CustomOperatingSystem'
  );
});

test('describeDevice limits an unrecognized user agent to 100 characters', () => {
  const userAgent = 'X'.repeat(150);

  assert.equal(describeDevice(userAgent), 'X'.repeat(100));
});

test('getClientIp returns the Express-resolved request IP', () => {
  assert.equal(getClientIp({ ip: '203.0.113.25' }), '203.0.113.25');
});

test('getClientIp returns null when the request IP is missing', () => {
  assert.equal(getClientIp({}), null);
  assert.equal(getClientIp({ ip: null }), null);
  assert.equal(getClientIp({ ip: '' }), null);
});

test('recordLoginDevice skips database work when the user ID is missing', async () => {
  const result = await recordLoginDevice({
    user: { email: 'user@example.com' },
    req: makeRequest()
  });

  assert.deepEqual(result, { isNewDevice: false });
  assert.equal(emailCalls.length, 0);
});

test('recordLoginDevice skips database work when the user is null', async () => {
  const result = await recordLoginDevice({
    user: null,
    req: makeRequest()
  });

  assert.deepEqual(result, { isNewDevice: false });
});

test('recordLoginDevice updates an existing device without sending an email', async () => {
  const calls = [];
  const existingDevice = { id: 'device-record-1' };

  prismaMock.loginDevice.findUnique = async (args) => {
    calls.push(['findUnique', args]);
    return existingDevice;
  };

  prismaMock.loginDevice.update = async (args) => {
    calls.push(['update', args]);
    return {};
  };

  const req = makeRequest({
    userAgent: 'Mozilla/5.0 Chrome/120.0 Windows',
    deviceId: 'stable-device-1',
    ip: '203.0.113.15'
  });

  const result = await recordLoginDevice({
    user: makeUser(),
    req
  });

  assert.deepEqual(result, { isNewDevice: false });
  assert.equal(calls.length, 2);
  assert.equal(calls[0][0], 'findUnique');
  assert.deepEqual(calls[0][1].where.userId_deviceKey, {
    userId: 'user-123',
    deviceKey: buildDeviceKey(
      'Mozilla/5.0 Chrome/120.0 Windows',
      'stable-device-1'
    )
  });

  assert.equal(calls[1][0], 'update');
  assert.equal(calls[1][1].where.id, existingDevice.id);
  assert.equal(calls[1][1].data.label, 'Chrome on Windows');
  assert.equal(calls[1][1].data.lastIp, '203.0.113.15');
  assert.ok(calls[1][1].data.lastSeenAt instanceof Date);
  assert.equal(emailCalls.length, 0);
});

test('recordLoginDevice creates the first device without sending an alert', async () => {
  let createArgs;

  prismaMock.loginDevice.count = async () => 0;
  prismaMock.loginDevice.create = async (args) => {
    createArgs = args;
    return {};
  };

  const result = await recordLoginDevice({
    user: makeUser(),
    req: makeRequest()
  });

  assert.deepEqual(result, { isNewDevice: false });
  assert.equal(createArgs.data.userId, 'user-123');
  assert.equal(createArgs.data.deviceKey, buildDeviceKey(
    'Mozilla/5.0 Chrome/120.0 Windows',
    undefined
  ));
  assert.equal(createArgs.data.label, 'Chrome on Windows');
  assert.equal(createArgs.data.lastIp, '192.0.2.10');
  assert.equal(emailCalls.length, 0);
});

test('recordLoginDevice creates a new device and sends an alert when devices already exist', async () => {
  let createArgs;

  prismaMock.loginDevice.count = async () => 2;
  prismaMock.loginDevice.create = async (args) => {
    createArgs = args;
    return {};
  };

  const req = makeRequest({
    userAgent: 'Mozilla/5.0 Firefox/120.0 Linux',
    deviceId: 'new-device-456',
    ip: '198.51.100.20'
  });

  const result = await recordLoginDevice({
    user: makeUser(),
    req
  });

  assert.deepEqual(result, { isNewDevice: true });
  assert.equal(createArgs.data.userId, 'user-123');
  assert.equal(createArgs.data.deviceKey, buildDeviceKey(
    'Mozilla/5.0 Firefox/120.0 Linux',
    'new-device-456'
  ));

  assert.equal(emailCalls.length, 1);
  assert.equal(emailCalls[0].toEmail, 'user@example.com');
  assert.equal(emailCalls[0].name, 'Test User');
  assert.equal(emailCalls[0].device, 'Firefox on Linux');
  assert.equal(emailCalls[0].ipAddress, '198.51.100.20');
  assert.ok(emailCalls[0].signedInAt instanceof Date);
});

test('recordLoginDevice reports a new device without sending an email when the user has no email', async () => {
  prismaMock.loginDevice.count = async () => 1;

  const result = await recordLoginDevice({
    user: makeUser({ email: null }),
    req: makeRequest()
  });

  assert.deepEqual(result, { isNewDevice: true });
  assert.equal(emailCalls.length, 0);
});

test('recordLoginDevice passes a missing request IP as null when creating a device', async () => {
  let createArgs;

  prismaMock.loginDevice.count = async () => 0;
  prismaMock.loginDevice.create = async (args) => {
    createArgs = args;
    return {};
  };

  const result = await recordLoginDevice({
    user: makeUser(),
    req: makeRequest({ ip: null })
  });

  assert.deepEqual(result, { isNewDevice: false });
  assert.equal(createArgs.data.lastIp, null);
});

test('recordLoginDevice uses Unknown device when the user agent is missing', async () => {
  let createArgs;

  prismaMock.loginDevice.count = async () => 0;
  prismaMock.loginDevice.create = async (args) => {
    createArgs = args;
    return {};
  };

  const result = await recordLoginDevice({
    user: makeUser(),
    req: makeRequest({ userAgent: null })
  });

  assert.deepEqual(result, { isNewDevice: false });
  assert.equal(createArgs.data.label, 'Unknown device');
});

test('recordLoginDevice returns false and logs when the device lookup fails', async () => {
  const expectedError = new Error('Database lookup failed');
  const logged = [];
  const originalError = console.error;

  prismaMock.loginDevice.findUnique = async () => {
    throw expectedError;
  };

  console.error = (...args) => logged.push(args);

  try {
    const result = await recordLoginDevice({
      user: makeUser(),
      req: makeRequest()
    });

    assert.deepEqual(result, { isNewDevice: false });
    assert.equal(logged.length, 1);
    assert.equal(logged[0][0], 'Record login device error:');
    assert.equal(logged[0][1], expectedError);
  } finally {
    console.error = originalError;
  }
});

test('recordLoginDevice returns false and logs when counting known devices fails', async () => {
  const expectedError = new Error('Database count failed');
  const logged = [];
  const originalError = console.error;

  prismaMock.loginDevice.count = async () => {
    throw expectedError;
  };

  console.error = (...args) => logged.push(args);

  try {
    const result = await recordLoginDevice({
      user: makeUser(),
      req: makeRequest()
    });

    assert.deepEqual(result, { isNewDevice: false });
    assert.equal(logged.length, 1);
    assert.equal(logged[0][1], expectedError);
  } finally {
    console.error = originalError;
  }
});

test('recordLoginDevice returns false and logs when creating a device fails', async () => {
  const expectedError = new Error('Database create failed');
  const logged = [];
  const originalError = console.error;

  prismaMock.loginDevice.create = async () => {
    throw expectedError;
  };

  console.error = (...args) => logged.push(args);

  try {
    const result = await recordLoginDevice({
      user: makeUser(),
      req: makeRequest()
    });

    assert.deepEqual(result, { isNewDevice: false });
    assert.equal(logged.length, 1);
    assert.equal(logged[0][1], expectedError);
  } finally {
    console.error = originalError;
  }
});

test('recordLoginDevice returns false and logs when updating an existing device fails', async () => {
  const expectedError = new Error('Database update failed');
  const logged = [];
  const originalError = console.error;

  prismaMock.loginDevice.findUnique = async () => ({ id: 'existing-1' });
  prismaMock.loginDevice.update = async () => {
    throw expectedError;
  };

  console.error = (...args) => logged.push(args);

  try {
    const result = await recordLoginDevice({
      user: makeUser(),
      req: makeRequest()
    });

    assert.deepEqual(result, { isNewDevice: false });
    assert.equal(logged.length, 1);
    assert.equal(logged[0][1], expectedError);
  } finally {
    console.error = originalError;
  }
});

test('recordLoginDevice swallows and logs new-device email failures', async () => {
  const expectedError = new Error('Email delivery failed');
  const logged = [];
  const originalError = console.error;

  prismaMock.loginDevice.count = async () => 1;
  emailError = expectedError;

  console.error = (...args) => logged.push(args);

  try {
    const result = await recordLoginDevice({
      user: makeUser(),
      req: makeRequest()
    });

    assert.deepEqual(result, { isNewDevice: false });
    assert.equal(emailCalls.length, 1);
    assert.equal(logged.length, 1);
    assert.equal(logged[0][1], expectedError);
  } finally {
    console.error = originalError;
  }
});

test('recordLoginDevice swallows malformed request errors', async () => {
  const logged = [];
  const originalError = console.error;

  console.error = (...args) => logged.push(args);

  try {
    const result = await recordLoginDevice({
      user: makeUser(),
      req: {}
    });

    assert.deepEqual(result, { isNewDevice: false });
    assert.equal(logged.length, 1);
    assert.equal(logged[0][0], 'Record login device error:');
  } finally {
    console.error = originalError;
  }
});
