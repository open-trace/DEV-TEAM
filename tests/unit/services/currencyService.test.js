// Unit tests for the currency service.
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

process.env.EXCHANGE_RATE_API_KEY = 'unit-test-exchange-rate-key';
process.env.EXCHANGE_RATE_API_URL = 'https://rates.example.test/v6/';
process.env.EXCHANGE_RATE_CACHE_HOURS = '24';

let getCalls = [];
let getResponse;
let getError;

const axiosMock = {
  get: async (...args) => {
    getCalls.push(args);

    if (getError) {
      throw getError;
    }

    return getResponse;
  }
};

const originalLoad = Module._load;

Module._load = function (request, parent, isMain) {
  if (
    request === 'axios' &&
    parent &&
    parent.filename &&
    parent.filename.endsWith('/src/services/currencyService.js')
  ) {
    return axiosMock;
  }

  return originalLoad.call(this, request, parent, isMain);
};

const currencyService = require('../../../src/services/currencyService');

Module._load = originalLoad;

const {
  normalizeCurrencyCode,
  getUsdExchangeRates,
  getUsdExchangeRate,
  convertUsdAmount,
  clearExchangeRateCache
} = currencyService;

const successfulResponse = () => ({
  data: {
    result: 'success',
    base_code: 'USD',
    conversion_rates: {
      USD: 1,
      KES: 130.5,
      EUR: 0.92,
      GBP: 0.79
    },
    time_last_update_utc: 'Sat, 05 Dec 2026 00:00:01 +0000',
    time_next_update_utc: 'Sun, 06 Dec 2026 00:00:01 +0000'
  }
});

function resetMocks() {
  getCalls = [];
  getResponse = successfulResponse();
  getError = null;

  process.env.EXCHANGE_RATE_API_KEY = 'unit-test-exchange-rate-key';
  process.env.EXCHANGE_RATE_API_URL = 'https://rates.example.test/v6/';
  process.env.EXCHANGE_RATE_CACHE_HOURS = '24';

  clearExchangeRateCache();
}

async function silenceConsoleError(callback) {
  const originalConsoleError = console.error;
  console.error = () => {};

  try {
    return await callback();
  } finally {
    console.error = originalConsoleError;
  }
}

test.beforeEach(resetMocks);

// -----------------------------------------------------------------------------
// normalizeCurrencyCode
// -----------------------------------------------------------------------------

test('normalizes a valid currency code to uppercase', () => {
  assert.equal(normalizeCurrencyCode('kes'), 'KES');
  assert.equal(normalizeCurrencyCode('USD'), 'USD');
});

test('trims whitespace around a currency code', () => {
  assert.equal(normalizeCurrencyCode(' kes '), 'KES');
});

test('rejects currency codes that are not strings', () => {
  for (const value of [null, undefined, 123, {}, [], true]) {
    assert.throws(
      () => normalizeCurrencyCode(value),
      {
        message: 'Currency must be a three-letter code',
        code: 'INVALID_CURRENCY_CODE'
      }
    );
  }
});

test('rejects currency codes that are not exactly three letters', () => {
  for (const value of ['', 'K', 'KE', 'KESA', '12A', 'K3S', 'K-E', 'K E']) {
    assert.throws(
      () => normalizeCurrencyCode(value),
      {
        message: 'Currency must be a three-letter code',
        code: 'INVALID_CURRENCY_CODE'
      }
    );
  }
});

// -----------------------------------------------------------------------------
// getUsdExchangeRates
// -----------------------------------------------------------------------------

test('fetches exchange rates using the configured API URL and key', async () => {
  const result = await getUsdExchangeRates();

  assert.equal(getCalls.length, 1);
  assert.equal(
    getCalls[0][0],
    'https://rates.example.test/v6/unit-test-exchange-rate-key/latest/USD'
  );
  assert.deepEqual(getCalls[0][1], { timeout: 10000 });
  assert.equal(result.baseCurrency, 'USD');
  assert.equal(result.rates.KES, 130.5);
});

test('removes trailing slashes from the configured API URL', async () => {
  process.env.EXCHANGE_RATE_API_URL = 'https://custom.example.test/api///';

  await getUsdExchangeRates();

  assert.equal(
    getCalls[0][0],
    'https://custom.example.test/api/unit-test-exchange-rate-key/latest/USD'
  );
});

test('uses the default API URL when no custom URL is configured', async () => {
  delete process.env.EXCHANGE_RATE_API_URL;

  await getUsdExchangeRates();

  assert.equal(
    getCalls[0][0],
    'https://v6.exchangerate-api.com/v6/unit-test-exchange-rate-key/latest/USD'
  );
});

test('rejects a missing exchange-rate API key', async () => {
  delete process.env.EXCHANGE_RATE_API_KEY;

  await assert.rejects(
    getUsdExchangeRates(),
    { message: 'Exchange-rate API key is not configured' }
  );

  assert.equal(getCalls.length, 0);
});

test('returns update timestamps from the provider response', async () => {
  const result = await getUsdExchangeRates();

  assert.equal(
    result.lastUpdatedAt,
    'Sat, 05 Dec 2026 00:00:01 +0000'
  );
  assert.equal(
    result.nextUpdateAt,
    'Sun, 06 Dec 2026 00:00:01 +0000'
  );
});

test('returns null timestamps when the provider omits update timestamps', async () => {
  getResponse.data.time_last_update_utc = undefined;
  getResponse.data.time_next_update_utc = undefined;

  const result = await getUsdExchangeRates();

  assert.equal(result.lastUpdatedAt, null);
  assert.equal(result.nextUpdateAt, null);
});

test('reuses cached exchange rates without another API request', async () => {
  const firstResult = await getUsdExchangeRates();
  const secondResult = await getUsdExchangeRates();

  assert.strictEqual(secondResult, firstResult);
  assert.equal(getCalls.length, 1);
});

test('clears the cached exchange rates and fetches fresh data', async () => {
  await getUsdExchangeRates();

  clearExchangeRateCache();

  getResponse = {
    data: {
      ...successfulResponse().data,
      conversion_rates: {
        USD: 1,
        KES: 135
      }
    }
  };

  const result = await getUsdExchangeRates();

  assert.equal(getCalls.length, 2);
  assert.equal(result.rates.KES, 135);
});

test('fetches fresh exchange rates after the cache expires', async () => {
  const originalNow = Date.now;
  let currentTime = 1000000;

  try {
    Date.now = () => currentTime;
    process.env.EXCHANGE_RATE_CACHE_HOURS = '0.000001';

    await getUsdExchangeRates();

    assert.equal(getCalls.length, 1);

    currentTime += 10 * 1000;

    await getUsdExchangeRates();

    assert.equal(getCalls.length, 2);
  } finally {
    Date.now = originalNow;
  }
});

test('uses the default cache duration for invalid cache configuration', async () => {
  process.env.EXCHANGE_RATE_CACHE_HOURS = 'invalid';

  const originalNow = Date.now;
  let currentTime = 1000000;

  try {
    Date.now = () => currentTime;

    await getUsdExchangeRates();

    currentTime += 60 * 60 * 1000;

    await getUsdExchangeRates();

    assert.equal(getCalls.length, 1);
  } finally {
    Date.now = originalNow;
  }
});

test('uses the default cache duration for zero or negative configuration', async () => {
  for (const configuredHours of ['0', '-2']) {
    clearExchangeRateCache();
    getCalls = [];
    process.env.EXCHANGE_RATE_CACHE_HOURS = configuredHours;

    const originalNow = Date.now;
    let currentTime = 1000000;

    try {
      Date.now = () => currentTime;

      await getUsdExchangeRates();

      currentTime += 60 * 60 * 1000;

      await getUsdExchangeRates();

      assert.equal(getCalls.length, 1);
    } finally {
      Date.now = originalNow;
    }
  }
});

test('standardizes an Axios network error', async () => {
  getError = new Error('Network unavailable');

  await silenceConsoleError(async () => {
    await assert.rejects(
      getUsdExchangeRates(),
      { message: 'Unable to retrieve current exchange rates' }
    );
  });

  assert.equal(getCalls.length, 1);
});

test('standardizes an Axios error response', async () => {
  getError = {
    message: 'Request failed',
    response: {
      data: {
        'error-type': 'invalid-key'
      }
    }
  };

  await silenceConsoleError(async () => {
    await assert.rejects(
      getUsdExchangeRates(),
      { message: 'Unable to retrieve current exchange rates' }
    );
  });
});

test('rejects provider responses with an unsuccessful result', async () => {
  getResponse = {
    data: {
      result: 'error',
      'error-type': 'invalid-key'
    }
  };

  await silenceConsoleError(async () => {
    await assert.rejects(
      getUsdExchangeRates(),
      { message: 'Unable to retrieve current exchange rates' }
    );
  });
});

test('rejects provider responses without conversion rates', async () => {
  getResponse = {
    data: {
      result: 'success',
      base_code: 'USD'
    }
  };

  await silenceConsoleError(async () => {
    await assert.rejects(
      getUsdExchangeRates(),
      { message: 'Unable to retrieve current exchange rates' }
    );
  });
});

test('rejects a missing provider response body', async () => {
  getResponse = { data: null };

  await silenceConsoleError(async () => {
    await assert.rejects(
      getUsdExchangeRates(),
      { message: 'Unable to retrieve current exchange rates' }
    );
  });
});

// -----------------------------------------------------------------------------
// getUsdExchangeRate
// -----------------------------------------------------------------------------

test('returns a USD exchange rate of one without calling the provider', async () => {
  const result = await getUsdExchangeRate('usd');

  assert.deepEqual(result, {
    currency: 'USD',
    rate: 1,
    lastUpdatedAt: null,
    nextUpdateAt: null
  });

  assert.equal(getCalls.length, 0);
});

test('returns the requested currency rate and provider timestamps', async () => {
  const result = await getUsdExchangeRate('kes');

  assert.deepEqual(result, {
    currency: 'KES',
    rate: 130.5,
    lastUpdatedAt: 'Sat, 05 Dec 2026 00:00:01 +0000',
    nextUpdateAt: 'Sun, 06 Dec 2026 00:00:01 +0000'
  });

  assert.equal(getCalls.length, 1);
});

test('rejects a currency not supported by the provider', async () => {
  for (const rate of [undefined, null, '130.5', 0, -1]) {
    clearExchangeRateCache();

    getResponse = {
      data: {
        ...successfulResponse().data,
        conversion_rates: {
          USD: 1,
          KES: rate
        }
      }
    };

    await assert.rejects(
      getUsdExchangeRate('KES'),
      {
        message: 'Unsupported currency: KES',
        code: 'UNSUPPORTED_CURRENCY'
      }
    );
  }
});

test('does not request exchange rates for an invalid currency code', async () => {
  await assert.rejects(
    getUsdExchangeRate('KENYA'),
    { code: 'INVALID_CURRENCY_CODE' }
  );

  assert.equal(getCalls.length, 0);
});

// -----------------------------------------------------------------------------
// convertUsdAmount
// -----------------------------------------------------------------------------

test('converts a USD amount into the requested local currency', async () => {
  const result = await convertUsdAmount(10, 'KES');

  assert.deepEqual(result, {
    usdAmount: 10,
    localAmount: 1305,
    currency: 'KES',
    exchangeRate: 130.5,
    lastUpdatedAt: 'Sat, 05 Dec 2026 00:00:01 +0000',
    nextUpdateAt: 'Sun, 06 Dec 2026 00:00:01 +0000'
  });
});

test('rounds converted local amounts to two decimal places', async () => {
  getResponse.data.conversion_rates.KES = 130.567;

  const result = await convertUsdAmount(1.23, 'KES');

  assert.equal(result.localAmount, 160.6);
});

test('accepts numeric strings as USD amounts', async () => {
  const result = await convertUsdAmount('10.50', 'USD');

  assert.equal(result.usdAmount, 10.5);
  assert.equal(result.localAmount, 10.5);
  assert.equal(result.currency, 'USD');
  assert.equal(result.exchangeRate, 1);
  assert.equal(getCalls.length, 0);
});

test('accepts zero as a valid USD amount', async () => {
  const result = await convertUsdAmount(0, 'KES');

  assert.equal(result.usdAmount, 0);
  assert.equal(result.localAmount, 0);
});

test('rejects negative USD amounts', async () => {
  await assert.rejects(
    convertUsdAmount(-1, 'KES'),
    { message: 'USD amount must be a non-negative number' }
  );

  assert.equal(getCalls.length, 0);
});

test('rejects non-numeric USD amounts', async () => {
  for (const amount of ['invalid', NaN, Infinity, -Infinity]) {
    await assert.rejects(
      convertUsdAmount(amount, 'KES'),
      { message: 'USD amount must be a non-negative number' }
    );
  }

  assert.equal(getCalls.length, 0);
});

test('validates the currency before requesting conversion rates', async () => {
  await assert.rejects(
    convertUsdAmount(10, 'invalid'),
    { code: 'INVALID_CURRENCY_CODE' }
  );

  assert.equal(getCalls.length, 0);
});
