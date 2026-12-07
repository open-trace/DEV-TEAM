// Test token utilities
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = 'unit-test-secret-do-not-use-in-production';
process.env.JWT_EXPIRE = '1h';

const {
  generateToken,
  verifyToken,
  blacklistToken,
  isTokenBlacklisted,
  generateVerificationToken,
  getVerificationTokenExpiry
} = require('../../../src/utils/tokenUtils');

test('generates a JWT that verifies to the expected user ID', () => {
  const token = generateToken('test-user-123');
  const decoded = verifyToken(token);

  assert.equal(typeof token, 'string');
  assert.equal(decoded.userId, 'test-user-123');
});

test('returns null when a JWT cannot be verified', () => {
  const originalConsoleError = console.error;
  console.error = () => {};

  try {
    assert.equal(verifyToken('not-a-valid-token'), null);
  } finally {
    console.error = originalConsoleError;
  }
});

test('blacklists a token and identifies it as invalidated', () => {
  const token = `test-token-${Date.now()}-${Math.random()}`;

  assert.equal(isTokenBlacklisted(token), false);

  blacklistToken(token);

  assert.equal(isTokenBlacklisted(token), true);
});

test('generates a 64-character hexadecimal verification token', () => {
  const token = generateVerificationToken();

  assert.match(token, /^[a-f0-9]{64}$/);
});

test('verification tokens are independently generated', () => {
  assert.notEqual(generateVerificationToken(), generateVerificationToken());
});

test('verification token expiry is approximately 24 hours in the future', () => {
  const before = Date.now();
  const expiry = getVerificationTokenExpiry();
  const after = Date.now();

  const expectedDuration = 24 * 60 * 60 * 1000;

  assert.ok(expiry instanceof Date);
  assert.ok(expiry.getTime() >= before + expectedDuration - 1000);
  assert.ok(expiry.getTime() <= after + expectedDuration + 1000);
});
