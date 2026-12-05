// Test country normalization
const test = require('node:test');
const assert = require('node:assert/strict');

const { normalizeCountry } = require('../../../src/utils/countries');

test('normalizes a recognized country to its canonical English name', () => {
  assert.equal(normalizeCountry('Kenya'), 'Kenya');
});

test('normalization is case-insensitive and ignores surrounding whitespace', () => {
  assert.equal(normalizeCountry('  kEnYa  '), 'Kenya');
});

test('returns null for empty, non-string and unrecognized country values', () => {
  assert.equal(normalizeCountry(''), null);
  assert.equal(normalizeCountry('   '), null);
  assert.equal(normalizeCountry(null), null);
  assert.equal(normalizeCountry(123), null);
  assert.equal(normalizeCountry('NotARealCountry'), null);
});

test('normalizes valid ISO alpha-2 country codes to canonical English names', () => {
  assert.equal(normalizeCountry('KE'), 'Kenya');
  assert.equal(normalizeCountry('ke'), 'Kenya');
  assert.equal(normalizeCountry(' KE '), 'Kenya');
});
