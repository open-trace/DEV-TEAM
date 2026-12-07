// Test onboarding options
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  PROFESSIONS,
  REQUIRED_ACKNOWLEDGEMENTS,
  MAX_ORGANIZATION_LENGTH,
  MAX_INTENDED_USAGE_LENGTH,
  MIN_INTENDED_USAGE_LENGTH,
  normalizeProfession
} = require('../../../src/utils/onboardingOptions');

test('profession options are present and unique', () => {
  assert.ok(PROFESSIONS.length > 0);
  assert.equal(new Set(PROFESSIONS).size, PROFESSIONS.length);
});

test('required onboarding acknowledgements contain the expected keys', () => {
  assert.deepEqual(Object.keys(REQUIRED_ACKNOWLEDGEMENTS), [
    'privacyPolicy',
    'termsOfUse',
    'knowledgeCentre'
  ]);
});

test('onboarding field limits are configured', () => {
  assert.equal(MAX_ORGANIZATION_LENGTH, 191);
  assert.equal(MAX_INTENDED_USAGE_LENGTH, 2000);
  assert.equal(MIN_INTENDED_USAGE_LENGTH, 10);
});

test('profession normalization returns canonical spelling', () => {
  assert.equal(normalizeProfession('farmer'), 'Farmer');
  assert.equal(
    normalizeProfession('NGO / Development Practitioner'),
    'NGO / Development Practitioner'
  );
});

test('profession normalization rejects invalid input', () => {
  assert.equal(normalizeProfession(''), null);
  assert.equal(normalizeProfession(null), null);
  assert.equal(normalizeProfession(123), null);
  assert.equal(normalizeProfession('Not a profession'), null);
});
