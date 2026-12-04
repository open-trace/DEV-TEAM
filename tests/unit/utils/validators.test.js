// Test input validation
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  isValidEmail,
  isValidPassword,
  isValidName,
  isValidCountry,
  isValidOrganization,
  isValidIntendedUsage,
  isValidProfession,
  validateAcknowledgements
} = require('../../../src/utils/validators');

test('email validation accepts a normal email address', () => {
  assert.equal(isValidEmail('person@example.com'), true);
});

test('email validation rejects malformed addresses', () => {
  for (const email of ['', 'person', 'person@', '@example.com', 'person @example.com']) {
    assert.equal(isValidEmail(email), false, `Expected "${email}" to be rejected`);
  }
});

test('password validation enforces all required character groups', () => {
  assert.equal(isValidPassword('StrongPass123').isValid, true);
  assert.equal(isValidPassword('short').isValid, false);
  assert.equal(isValidPassword('lowercase123').isValid, false);
  assert.equal(isValidPassword('UPPERCASE123').isValid, false);
  assert.equal(isValidPassword('NoNumbersHere').isValid, false);
});

test('name validation accepts optional, valid and trimmed names', () => {
  assert.equal(isValidName(undefined), true);
  assert.equal(isValidName(''), true);
  assert.equal(isValidName('  Tina  '), true);
  assert.equal(isValidName('A'), false);
  assert.equal(isValidName('A'.repeat(51)), false);
});

test('country validation accepts recognized countries and rejects unknown values', () => {
  assert.equal(isValidCountry('Kenya'), true);
  assert.equal(isValidCountry(' kenya '), true);
  assert.equal(isValidCountry('NotARealCountry'), false);
  assert.equal(isValidCountry(''), false);
});

test('organization validation treats the field as optional', () => {
  assert.equal(isValidOrganization(undefined).isValid, true);
  assert.equal(isValidOrganization(null).isValid, true);
  assert.equal(isValidOrganization('   ').isValid, true);
  assert.equal(isValidOrganization('OpenTrace Africa').isValid, true);
});

test('organization validation rejects non-text and overlong values', () => {
  assert.equal(isValidOrganization(123).isValid, false);
  assert.equal(isValidOrganization('A'.repeat(192)).isValid, false);
});

test('intended usage must be non-empty and within the configured length limits', () => {
  assert.equal(isValidIntendedUsage('Research and analysis').isValid, true);
  assert.equal(isValidIntendedUsage('').isValid, false);
  assert.equal(isValidIntendedUsage('short').isValid, false);
  assert.equal(isValidIntendedUsage('A'.repeat(2001)).isValid, false);
});

test('profession validation accepts canonical values and formatting variations', () => {
  assert.equal(isValidProfession('Farmer'), true);
  assert.equal(isValidProfession('  farmer  '), true);
  assert.equal(isValidProfession('NGO / Development Practitioner'), true);
  assert.equal(isValidProfession('Unknown Profession'), false);
});

test('acknowledgements require every configured value to be boolean true', () => {
  const valid = {
    privacyPolicy: true,
    termsOfUse: true,
    knowledgeCentre: true
  };

  assert.equal(validateAcknowledgements(valid).isValid, true);
  assert.equal(validateAcknowledgements({ ...valid, termsOfUse: false }).isValid, false);
  assert.equal(validateAcknowledgements({ ...valid, termsOfUse: 'true' }).isValid, false);
  assert.equal(validateAcknowledgements(null).isValid, false);
  assert.equal(validateAcknowledgements([]).isValid, false);
});
