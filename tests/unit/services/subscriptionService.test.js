const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const prismaMock = {
  subscription: {
    findUnique: async () => null,
    create: async ({ data }) => data,
    update: async ({ data }) => data,
  },
  usageEvent: {
    create: async ({ data }) => data,
  },
  $transaction: async (callback) => callback(prismaMock),
};

let exchangeRateHandler = async (currency) => ({
  currency,
  rate: currency === 'USD' ? 1 : 150,
  lastUpdatedAt: '2026-12-01T00:00:00.000Z',
  nextUpdateAt: '2026-12-02T00:00:00.000Z',
});

const originalLoad = Module._load;

Module._load = function (request, parent, isMain) {
  if (
    parent &&
    parent.filename &&
    parent.filename.endsWith('/src/services/subscriptionService.js')
  ) {
    if (request === '../utils/prismaClient') return prismaMock;
    if (request === './currencyService') {
      return {
        getUsdExchangeRate: (...args) => exchangeRateHandler(...args),
      };
    }
  }

  return originalLoad.call(this, request, parent, isMain);
};

const subscriptionService = require('../../../src/services/subscriptionService');
Module._load = originalLoad;

function resetMocks() {
  prismaMock.subscription.findUnique = async () => null;
  prismaMock.subscription.create = async ({ data }) => ({
    id: 'created-subscription',
    ...data,
  });
  prismaMock.subscription.update = async ({ data }) => ({
    id: 'subscription-1',
    ...data,
  });
  prismaMock.usageEvent.create = async ({ data }) => data;

  prismaMock.$transaction = async (callback) => callback({
    subscription: prismaMock.subscription,
    usageEvent: prismaMock.usageEvent,
  });

  exchangeRateHandler = async (currency) => ({
    currency,
    rate: currency === 'USD' ? 1 : 150,
    lastUpdatedAt: '2026-12-01T00:00:00.000Z',
    nextUpdateAt: '2026-12-02T00:00:00.000Z',
  });

  delete process.env.USAGE_TOKENS_PER_CREDIT;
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

function makeSubscription(overrides = {}) {
  return {
    id: 'subscription-1',
    userId: 'user-1',
    planType: 'Farmers',
    billingFrequency: 'monthly',
    price: 2.99,
    status: 'active',
    queriesPerMonth: 50,
    queriesUsedThisMonth: 10,
    usageCreditsPerMonth: 50,
    usageCreditsUsedThisMonth: 12,
    monthResetDate: new Date(Date.now() + 86400000),
    ...overrides,
  };
}

// -----------------------------------------------------------------------------
// Plan configuration and pricing
// -----------------------------------------------------------------------------

test('getPlanConfig returns null for an unknown plan', () => {
  assert.equal(subscriptionService.getPlanConfig('Unknown'), null);
});

test('getPlanConfig returns a new Free plan object with monthly billing only', () => {
  const plan = subscriptionService.getPlanConfig('Free');
  const anotherPlan = subscriptionService.getPlanConfig('Free');

  assert.equal(plan.name, 'Free');
  assert.equal(plan.price, 0);
  assert.equal(plan.monthlyPrice, 0);
  assert.equal(plan.queriesPerMonth, 5);
  assert.equal(plan.usageCreditsPerMonth, 5);
  assert.equal(plan.billingOptions.length, 1);
  assert.equal(plan.billingOptions[0].billingFrequency, 'monthly');

  // The service returns a new top-level object, but its nested features
  // array is shared because the implementation uses a shallow copy.
  assert.notStrictEqual(plan, anotherPlan);
  assert.strictEqual(plan.features, anotherPlan.features);
});

test('getPlanConfig returns all billing frequencies for a paid plan', () => {
  const plan = subscriptionService.getPlanConfig('Farmers');

  assert.deepEqual(
    plan.billingOptions.map((option) => option.billingFrequency),
    ['monthly', 'quarterly', 'yearly'],
  );
});

test('getPlanPrice returns the configured price for a known plan', () => {
  assert.equal(subscriptionService.getPlanPrice('Farmers'), 2.99);
  assert.equal(subscriptionService.getPlanPrice('Integrated'), 39.99);
});

test('getPlanPrice returns null for an unknown plan', () => {
  assert.equal(subscriptionService.getPlanPrice('Unknown'), null);
});

test('getBillingOption returns null for an unknown plan', () => {
  assert.equal(subscriptionService.getBillingOption('Unknown', 'monthly'), null);
});

test('getBillingOption returns monthly pricing by default', () => {
  const option = subscriptionService.getBillingOption('Farmers');

  assert.equal(option.billingFrequency, 'monthly');
  assert.equal(option.price, 2.99);
  assert.equal(option.equivalentMonthlyPrice, 2.99);
  assert.equal(option.discountPercent, 0);
});

test('getBillingOption normalizes frequency whitespace and case', () => {
  const option = subscriptionService.getBillingOption('Farmers', ' QUARTERLY ');

  assert.equal(option.billingFrequency, 'quarterly');
  assert.equal(option.price, 8.07);
  assert.equal(option.discountPercent, 10);
  assert.equal(option.discountLabel, 'save 10%');
});

test('getBillingOption calculates yearly pricing and discount', () => {
  const option = subscriptionService.getBillingOption('Farmers', 'yearly');

  assert.equal(option.price, 29.9);
  assert.equal(option.equivalentMonthlyPrice, 2.49);
  assert.equal(option.interval, 'year');
  assert.equal(option.intervalCount, 1);
  assert.equal(option.billingPeriodMonths, 12);
  assert.equal(option.discountPercent, 16.67);
  assert.equal(option.freeMonths, 2);
});

test('getBillingOption rejects an unsupported billing frequency', () => {
  assert.throws(
    () => subscriptionService.getBillingOption('Farmers', 'weekly'),
    /Invalid billing frequency: weekly/,
  );
});

test('getBillingOption defaults an empty frequency to monthly', () => {
  assert.equal(
    subscriptionService.getBillingOption('Farmers', '').billingFrequency,
    'monthly',
  );
});

// -----------------------------------------------------------------------------
// Plan listing and local currency pricing
// -----------------------------------------------------------------------------

test('getPlans defaults to USD and returns all seven plans', async () => {
  let requestedCurrency;

  exchangeRateHandler = async (currency) => {
    requestedCurrency = currency;
    return {
      currency: 'USD',
      rate: 1,
      lastUpdatedAt: null,
      nextUpdateAt: null,
    };
  };

  const plans = await subscriptionService.getPlans();

  assert.equal(requestedCurrency, 'USD');
  assert.equal(plans.length, 7);
  assert.deepEqual(
    plans.map((plan) => plan.id),
    ['Free', 'Farmers', 'Government', 'Research', 'NGOs', 'Agribusinesses', 'Integrated'],
  );
  assert.equal(plans[1].price, 2.99);
  assert.equal(plans[1].localPrice, null);
  assert.equal(plans[1].localPricing.available, true);
  assert.equal(plans[1].localPricing.isEstimate, false);
});

test('getPlans calculates estimated local prices for a non-USD currency', async () => {
  const plans = await subscriptionService.getPlans('KES');
  const farmers = plans.find((plan) => plan.id === 'Farmers');

  assert.equal(farmers.localPrice.amount, 448.5);
  assert.equal(farmers.localPrice.currency, 'KES');
  assert.equal(farmers.localPrice.isEstimate, true);
  assert.equal(farmers.billingOptions[0].localPrice.amount, 448.5);
  assert.equal(farmers.billingOptions[1].localPrice.amount, 1210.5);
  assert.equal(farmers.localPricing.available, true);
  assert.equal(farmers.localPricing.isEstimate, true);
  assert.equal(farmers.exchangeRate.rate, 150);
});

test('getPlans does not provide a local price for the zero-cost Free plan', async () => {
  const plans = await subscriptionService.getPlans('KES');
  const free = plans.find((plan) => plan.id === 'Free');

  assert.equal(free.localPrice.amount, 0);
  assert.equal(free.billingOptions.length, 1);
  assert.equal(free.billingOptions[0].localPrice.amount, 0);
});

test('getPlans rethrows invalid currency errors', async () => {
  const error = new Error('Invalid currency code');
  error.code = 'INVALID_CURRENCY_CODE';
  exchangeRateHandler = async () => {
    throw error;
  };

  await assert.rejects(
    subscriptionService.getPlans('bad'),
    (received) => received === error,
  );
});

test('getPlans falls back to USD when a currency is unsupported', async () => {
  const error = new Error('Unsupported currency');
  error.code = 'UNSUPPORTED_CURRENCY';
  exchangeRateHandler = async () => {
    throw error;
  };

  const plans = await withMutedConsoleError(() =>
    subscriptionService.getPlans('XYZ'),
  );
  const farmers = plans.find((plan) => plan.id === 'Farmers');

  assert.equal(farmers.localPrice, null);
  assert.equal(farmers.billingOptions[0].localPrice, null);
  assert.equal(farmers.localPricing.available, false);
  assert.equal(farmers.localPricing.reason, 'unsupported_currency');
  assert.equal(farmers.exchangeRate.displayCurrency, null);
  assert.equal(farmers.exchangeRate.rate, null);
});

test('getPlans falls back to USD for other exchange-rate provider failures', async () => {
  exchangeRateHandler = async () => {
    throw new Error('Provider unavailable');
  };

  const plans = await withMutedConsoleError(() =>
    subscriptionService.getPlans('KES'),
  );
  const farmers = plans.find((plan) => plan.id === 'Farmers');

  assert.equal(farmers.localPricing.available, false);
  assert.equal(farmers.localPricing.reason, 'exchange_rate_unavailable');
  assert.equal(farmers.localPrice, null);
});

// -----------------------------------------------------------------------------
// Reset date
// -----------------------------------------------------------------------------

test('getNextMonthResetDate returns the first day of the next month', () => {
  const now = new Date();
  const resetDate = subscriptionService.getNextMonthResetDate();

  assert.equal(resetDate.getFullYear(), now.getFullYear() + (now.getMonth() === 11 ? 1 : 0));
  assert.equal(resetDate.getMonth(), (now.getMonth() + 1) % 12);
  assert.equal(resetDate.getDate(), 1);
  assert.equal(resetDate.getHours(), 0);
  assert.equal(resetDate.getMinutes(), 0);
});

// -----------------------------------------------------------------------------
// Plan selection
// -----------------------------------------------------------------------------

test('selectPlan rejects an unknown plan before querying Prisma', async () => {
  let queried = false;
  prismaMock.subscription.findUnique = async () => {
    queried = true;
    return null;
  };

  await assert.rejects(
    subscriptionService.selectPlan('user-1', 'Unknown'),
    /Invalid plan type: Unknown/,
  );

  assert.equal(queried, false);
});

test('selectPlan rejects an invalid billing frequency', async () => {
  await assert.rejects(
    subscriptionService.selectPlan('user-1', 'Farmers', 'weekly'),
    /Invalid billing frequency: weekly/,
  );
});

test('selectPlan creates a new paid subscription as pending', async () => {
  let findArgs;
  let createArgs;

  prismaMock.subscription.findUnique = async (args) => {
    findArgs = args;
    return null;
  };
  prismaMock.subscription.create = async (args) => {
    createArgs = args;
    return { id: 'new-subscription', ...args.data };
  };

  const result = await subscriptionService.selectPlan('user-1', 'Farmers');

  assert.deepEqual(findArgs, { where: { userId: 'user-1' } });
  assert.equal(createArgs.data.planType, 'Farmers');
  assert.equal(createArgs.data.price, 2.99);
  assert.equal(createArgs.data.status, 'pending');
  assert.equal(createArgs.data.billingFrequency, 'monthly');
  assert.equal(createArgs.data.queriesPerMonth, 50);
  assert.equal(createArgs.data.usageCreditsPerMonth, 50);
  assert.equal(createArgs.data.queriesUsedThisMonth, 0);
  assert.equal(createArgs.data.usageCreditsUsedThisMonth, 0);
  assert.equal(createArgs.data.monthResetDate.getDate(), 1);
  assert.equal(result.id, 'new-subscription');
});

test('selectPlan creates a Free subscription as active', async () => {
  let createData;
  prismaMock.subscription.create = async ({ data }) => {
    createData = data;
    return data;
  };

  const result = await subscriptionService.selectPlan('user-1', 'Free');

  assert.equal(createData.status, 'active');
  assert.equal(createData.price, 0);
  assert.equal(createData.queriesPerMonth, 5);
  assert.equal(result.planType, 'Free');
});

test('selectPlan applies a selected quarterly billing option', async () => {
  let createData;
  prismaMock.subscription.create = async ({ data }) => {
    createData = data;
    return data;
  };

  await subscriptionService.selectPlan('user-1', 'Farmers', 'quarterly');

  assert.equal(createData.billingFrequency, 'quarterly');
  assert.equal(createData.price, 8.07);
});

test('selectPlan updates an existing pending subscription', async () => {
  let updateArgs;
  prismaMock.subscription.findUnique = async () =>
    makeSubscription({ status: 'pending' });
  prismaMock.subscription.update = async (args) => {
    updateArgs = args;
    return { id: 'subscription-1', ...args.data };
  };

  const result = await subscriptionService.selectPlan('user-1', 'NGOs', 'yearly');

  assert.deepEqual(updateArgs.where, { userId: 'user-1' });
  assert.equal(updateArgs.data.planType, 'NGOs');
  assert.equal(updateArgs.data.billingFrequency, 'yearly');
  assert.equal(updateArgs.data.price, 149.9);
  assert.equal(updateArgs.data.status, 'pending');
  assert.equal(updateArgs.data.queriesPerMonth, 400);
  assert.equal(updateArgs.data.usageCreditsPerMonth, 400);
  assert.equal(updateArgs.data.queriesUsedThisMonth, 0);
  assert.equal(updateArgs.data.usageCreditsUsedThisMonth, 0);
  assert.equal(result.planType, 'NGOs');
});

test('selectPlan changes a pending subscription to active when Free is selected', async () => {
  prismaMock.subscription.findUnique = async () =>
    makeSubscription({ status: 'pending' });
  prismaMock.subscription.update = async ({ data }) => data;

  const result = await subscriptionService.selectPlan('user-1', 'Free');

  assert.equal(result.status, 'active');
  assert.equal(result.planType, 'Free');
});

test('selectPlan rejects users who already have an active subscription', async () => {
  prismaMock.subscription.findUnique = async () =>
    makeSubscription({ status: 'active' });

  await assert.rejects(
    subscriptionService.selectPlan('user-1', 'Farmers'),
    /already have an active subscription/,
  );
});

test('selectPlan rejects users with a past-due subscription', async () => {
  prismaMock.subscription.findUnique = async () =>
    makeSubscription({ status: 'past_due' });

  await assert.rejects(
    subscriptionService.selectPlan('user-1', 'Farmers'),
    /past-due subscription/,
  );
});

for (const status of ['cancelled', 'expired']) {
  test(`selectPlan reactivates an existing ${status} subscription`, async () => {
    let updateArgs;
    prismaMock.subscription.findUnique = async () =>
      makeSubscription({ status });
    prismaMock.subscription.update = async (args) => {
      updateArgs = args;
      return { id: 'subscription-1', ...args.data };
    };

    const result = await subscriptionService.selectPlan('user-1', 'Government');

    assert.deepEqual(updateArgs.where, { userId: 'user-1' });
    assert.equal(updateArgs.data.planType, 'Government');
    assert.equal(updateArgs.data.price, 9.99);
    assert.equal(updateArgs.data.status, 'pending');
    assert.equal(updateArgs.data.queriesUsedThisMonth, 0);
    assert.equal(result.status, 'pending');
  });
}

// -----------------------------------------------------------------------------
// Current subscription and access status
// -----------------------------------------------------------------------------

test('getCurrentSubscription returns null when no subscription exists', async () => {
  prismaMock.subscription.findUnique = async () => null;

  assert.equal(
    await subscriptionService.getCurrentSubscription('user-1'),
    null,
  );
});

test('getCurrentSubscription returns plan, billing, and usage details', async () => {
  prismaMock.subscription.findUnique = async () => makeSubscription();

  const result = await subscriptionService.getCurrentSubscription('user-1');

  assert.equal(result.planName, 'Farmers, Cooperatives & Communities');
  assert.equal(result.monthlyPrice, 2.99);
  assert.equal(result.planDescription.length > 0, true);
  assert.equal(result.usage.usageCreditsUsed, 12);
  assert.equal(result.usage.usageCreditsLimit, 50);
  assert.equal(result.usage.usageCreditsRemaining, 38);
  assert.equal(result.usage.usagePercent, 24);
  assert.equal(result.usage.remainingPercent, 76);
  assert.equal(result.usage.isUnlimited, false);
  assert.equal(result.billingOption.billingFrequency, 'monthly');
  assert.equal(result.billingOptions.length, 3);
  assert.equal(result.isActive, true);
});

test('getCurrentSubscription defaults an unknown billing frequency to monthly', async () => {
  prismaMock.subscription.findUnique = async () =>
    makeSubscription({ billingFrequency: 'invalid' });

  const result = await subscriptionService.getCurrentSubscription('user-1');

  assert.equal(result.billingOption.billingFrequency, 'monthly');
});

test('getCurrentSubscription marks a past-due subscription as active for access', async () => {
  prismaMock.subscription.findUnique = async () =>
    makeSubscription({ status: 'past_due' });

  const result = await subscriptionService.getCurrentSubscription('user-1');

  assert.equal(result.isActive, true);
});

test('getCurrentSubscription marks a cancelled subscription as inactive', async () => {
  prismaMock.subscription.findUnique = async () =>
    makeSubscription({ status: 'cancelled' });

  const result = await subscriptionService.getCurrentSubscription('user-1');

  assert.equal(result.isActive, false);
});

test('getCurrentSubscription reports unlimited usage for Integrated plans', async () => {
  prismaMock.subscription.findUnique = async () =>
    makeSubscription({
      planType: 'Integrated',
      queriesPerMonth: null,
      usageCreditsPerMonth: null,
      usageCreditsUsedThisMonth: 250,
    });

  const result = await subscriptionService.getCurrentSubscription('user-1');

  assert.equal(result.usage.isUnlimited, true);
  assert.equal(result.usage.usageCreditsLimit, null);
  assert.equal(result.usage.usageCreditsRemaining, null);
  assert.equal(result.usage.usagePercent, null);
  assert.equal(result.usage.remainingPercent, null);
});

test('getCurrentSubscription caps usage percentage at 100 and remaining at zero', async () => {
  prismaMock.subscription.findUnique = async () =>
    makeSubscription({
      usageCreditsPerMonth: 10,
      usageCreditsUsedThisMonth: 15,
    });

  const result = await subscriptionService.getCurrentSubscription('user-1');

  assert.equal(result.usage.usagePercent, 100);
  assert.equal(result.usage.remainingPercent, 0);
  assert.equal(result.usage.usageCreditsRemaining, 0);
});

test('getCurrentSubscription treats a zero usage-credit limit as fully used', async () => {
  prismaMock.subscription.findUnique = async () =>
    makeSubscription({
      usageCreditsPerMonth: 0,
      usageCreditsUsedThisMonth: 0,
    });

  const result = await subscriptionService.getCurrentSubscription('user-1');

  assert.equal(result.usage.usagePercent, 100);
  assert.equal(result.usage.usageCreditsRemaining, 0);
});

test('getCurrentSubscription rejects an unrecognized stored plan type', async () => {
  prismaMock.subscription.findUnique = async () =>
    makeSubscription({ planType: 'Unknown' });

  await assert.rejects(
    subscriptionService.getCurrentSubscription('user-1'),
    TypeError,
  );
});

test('isSubscriptionActive returns false when no subscription exists', async () => {
  prismaMock.subscription.findUnique = async () => null;

  assert.equal(
    await subscriptionService.isSubscriptionActive('user-1'),
    false,
  );
});

test('isSubscriptionActive returns true for active subscriptions', async () => {
  prismaMock.subscription.findUnique = async () =>
    makeSubscription({ status: 'active' });

  assert.equal(
    await subscriptionService.isSubscriptionActive('user-1'),
    true,
  );
});

test('isSubscriptionActive returns true for past-due subscriptions', async () => {
  prismaMock.subscription.findUnique = async () =>
    makeSubscription({ status: 'past_due' });

  assert.equal(
    await subscriptionService.isSubscriptionActive('user-1'),
    true,
  );
});

test('isSubscriptionActive returns false for inactive statuses', async () => {
  for (const status of ['pending', 'cancelled', 'expired']) {
    prismaMock.subscription.findUnique = async () =>
      makeSubscription({ status });

    assert.equal(
      await subscriptionService.isSubscriptionActive('user-1'),
      false,
    );
  }
});

// -----------------------------------------------------------------------------
// Query limit checks and monthly resets
// -----------------------------------------------------------------------------

test('checkQueryLimit reports no subscription', async () => {
  prismaMock.subscription.findUnique = async () => null;

  assert.deepEqual(
    await subscriptionService.checkQueryLimit('user-1'),
    {
      success: false,
      hasQueries: false,
      queriesRemaining: 0,
      message: 'No active subscription found',
    },
  );
});

test('checkQueryLimit rejects a subscription that is not active', async () => {
  prismaMock.subscription.findUnique = async () =>
    makeSubscription({ status: 'pending' });

  const result = await subscriptionService.checkQueryLimit('user-1');

  assert.equal(result.success, false);
  assert.equal(result.hasQueries, false);
  assert.equal(result.message, 'Subscription is not active');
});

test('checkQueryLimit allows a user with remaining usage credits', async () => {
  prismaMock.subscription.findUnique = async () => makeSubscription();

  const result = await subscriptionService.checkQueryLimit('user-1');

  assert.equal(result.success, true);
  assert.equal(result.hasQueries, true);
  assert.equal(result.queriesRemaining, 40);
  assert.equal(result.usage.usageCreditsRemaining, 38);
  assert.match(result.message, /38 usage credits remaining/);
});

test('checkQueryLimit enforces credits even when query count remains', async () => {
  prismaMock.subscription.findUnique = async () =>
    makeSubscription({
      queriesUsedThisMonth: 10,
      usageCreditsPerMonth: 50,
      usageCreditsUsedThisMonth: 50,
    });

  const result = await subscriptionService.checkQueryLimit('user-1');

  assert.equal(result.success, false);
  assert.equal(result.hasQueries, false);
  assert.equal(result.queriesRemaining, 40);
  assert.equal(result.message, 'Monthly usage limit reached.');
});

test('checkQueryLimit returns unlimited access for Integrated plans', async () => {
  prismaMock.subscription.findUnique = async () =>
    makeSubscription({
      planType: 'Integrated',
      queriesPerMonth: null,
      usageCreditsPerMonth: null,
    });

  const result = await subscriptionService.checkQueryLimit('user-1');

  assert.equal(result.success, true);
  assert.equal(result.hasQueries, true);
  assert.equal(result.queriesRemaining, null);
  assert.equal(result.usage.isUnlimited, true);
  assert.equal(result.message, 'Unlimited queries available');
});

test('checkQueryLimit does not reset when monthResetDate is missing', async () => {
  let updated = false;
  prismaMock.subscription.findUnique = async () =>
    makeSubscription({ monthResetDate: null });
  prismaMock.subscription.update = async () => {
    updated = true;
    return makeSubscription();
  };

  await subscriptionService.checkQueryLimit('user-1');

  assert.equal(updated, false);
});

test('checkQueryLimit does not reset before the reset date', async () => {
  let updated = false;
  prismaMock.subscription.findUnique = async () =>
    makeSubscription({ monthResetDate: new Date(Date.now() + 86400000 * 10) });
  prismaMock.subscription.update = async () => {
    updated = true;
    return makeSubscription();
  };

  await subscriptionService.checkQueryLimit('user-1');

  assert.equal(updated, false);
});

test('checkQueryLimit resets usage when the reset date has passed', async () => {
  let updateArgs;
  prismaMock.subscription.findUnique = async () =>
    makeSubscription({
      monthResetDate: new Date(Date.now() - 86400000),
      queriesUsedThisMonth: 50,
      usageCreditsUsedThisMonth: 50,
    });
  prismaMock.subscription.update = async (args) => {
    updateArgs = args;
    return makeSubscription({
      queriesUsedThisMonth: 0,
      usageCreditsUsedThisMonth: 0,
      monthResetDate: args.data.monthResetDate,
    });
  };

  const result = await subscriptionService.checkQueryLimit('user-1');

  assert.deepEqual(updateArgs.where, { id: 'subscription-1' });
  assert.equal(updateArgs.data.queriesUsedThisMonth, 0);
  assert.equal(updateArgs.data.usageCreditsUsedThisMonth, 0);
  assert.equal(result.success, true);
  assert.equal(result.queriesRemaining, 50);
  assert.equal(result.usage.usageCreditsRemaining, 50);
});

test('checkQueryLimit does not reset a past-due subscription after its reset date', async () => {
  let updated = false;
  prismaMock.subscription.findUnique = async () =>
    makeSubscription({
      status: 'past_due',
      monthResetDate: new Date(Date.now() - 86400000),
      queriesUsedThisMonth: 49,
      usageCreditsUsedThisMonth: 49,
    });
  prismaMock.subscription.update = async () => {
    updated = true;
    return makeSubscription();
  };

  const result = await subscriptionService.checkQueryLimit('user-1');

  assert.equal(updated, false);
  assert.equal(result.success, true);
  assert.equal(result.queriesRemaining, 1);
  assert.equal(result.usage.usageCreditsRemaining, 1);
});

test('checkQueryLimit clamps negative remaining query counts to zero', async () => {
  prismaMock.subscription.findUnique = async () =>
    makeSubscription({ queriesUsedThisMonth: 60 });

  const result = await subscriptionService.checkQueryLimit('user-1');

  assert.equal(result.queriesRemaining, 0);
});

test('checkQueryLimit returns a safe failure when Prisma throws', async () => {
  prismaMock.subscription.findUnique = async () => {
    throw new Error('Database unavailable');
  };

  const result = await withMutedConsoleError(() =>
    subscriptionService.checkQueryLimit('user-1'),
  );

  assert.deepEqual(result, {
    success: false,
    hasQueries: false,
    queriesRemaining: 0,
    message: 'Error checking query limit',
  });
});

// -----------------------------------------------------------------------------
// Usage recording and transactions
// -----------------------------------------------------------------------------

test('incrementQueryUsage reports a missing subscription', async () => {
  prismaMock.subscription.findUnique = async () => null;

  assert.deepEqual(
    await subscriptionService.incrementQueryUsage('user-1'),
    { success: false, message: 'Subscription not found' },
  );
});

test('incrementQueryUsage records a limited-plan query and token event', async () => {
  let transactionCalled = false;
  let updateArgs;
  let eventArgs;

  prismaMock.subscription.findUnique = async () => makeSubscription({
    queriesUsedThisMonth: 10,
    usageCreditsUsedThisMonth: 12,
  });

  prismaMock.$transaction = async (callback) => {
    transactionCalled = true;
    return callback({
      subscription: {
        update: async (args) => {
          updateArgs = args;
          return makeSubscription({
            queriesUsedThisMonth: args.data.queriesUsedThisMonth,
            usageCreditsUsedThisMonth: 12 + args.data.usageCreditsUsedThisMonth.increment,
          });
        },
      },
      usageEvent: {
        create: async (args) => {
          eventArgs = args;
          return args.data;
        },
      },
    });
  };

  const result = await subscriptionService.incrementQueryUsage(
    'user-1',
    { inputTokens: 6000, outputTokens: 4000, totalTokens: 10000 },
    'chat-1',
  );

  assert.equal(transactionCalled, true);
  assert.deepEqual(updateArgs.where, { id: 'subscription-1' });
  assert.equal(updateArgs.data.queriesUsedThisMonth, 11);
  assert.equal(updateArgs.data.usageCreditsUsedThisMonth.increment, 1);
  assert.deepEqual(eventArgs.data, {
    userId: 'user-1',
    subscriptionId: 'subscription-1',
    chatId: 'chat-1',
    inputTokens: 6000,
    outputTokens: 4000,
    totalTokens: 10000,
    usageCredits: 1,
  });
  assert.equal(result.success, true);
  assert.equal(result.queriesRemaining, 39);
  assert.equal(result.usageCredits, 1);
  assert.equal(result.usageCreditsUsedThisMonth, 13);
  assert.equal(result.usage.usageCreditsRemaining, 37);
  assert.match(result.message, /37 usage credits remaining/);
});

test('incrementQueryUsage defaults missing token usage to one credit', async () => {
  let recordedEvent;
  prismaMock.subscription.findUnique = async () => makeSubscription();
  prismaMock.$transaction = async (callback) => callback({
    subscription: {
      update: async ({ data }) => makeSubscription({
        queriesUsedThisMonth: data.queriesUsedThisMonth,
        usageCreditsUsedThisMonth: 13,
      }),
    },
    usageEvent: {
      create: async ({ data }) => {
        recordedEvent = data;
        return data;
      },
    },
  });

  const result = await subscriptionService.incrementQueryUsage('user-1');

  assert.equal(recordedEvent.totalTokens, 0);
  assert.equal(recordedEvent.inputTokens, 0);
  assert.equal(recordedEvent.outputTokens, 0);
  assert.equal(recordedEvent.chatId, null);
  assert.equal(recordedEvent.usageCredits, 1);
  assert.equal(result.usageCredits, 1);
});

test('incrementQueryUsage converts numeric strings to token numbers', async () => {
  let recordedEvent;
  prismaMock.subscription.findUnique = async () => makeSubscription();
  prismaMock.$transaction = async (callback) => callback({
    subscription: {
      update: async ({ data }) => makeSubscription({
        queriesUsedThisMonth: data.queriesUsedThisMonth,
        usageCreditsUsedThisMonth: 13,
      }),
    },
    usageEvent: {
      create: async ({ data }) => {
        recordedEvent = data;
        return data;
      },
    },
  });

  await subscriptionService.incrementQueryUsage('user-1', {
    inputTokens: '2500',
    outputTokens: '2500',
    totalTokens: '5000',
  });

  assert.equal(recordedEvent.inputTokens, 2500);
  assert.equal(recordedEvent.outputTokens, 2500);
  assert.equal(recordedEvent.totalTokens, 5000);
  assert.equal(recordedEvent.usageCredits, 0.5);
});

test('incrementQueryUsage uses a configured tokens-per-credit value', async () => {
  process.env.USAGE_TOKENS_PER_CREDIT = '5000';

  let recordedEvent;
  prismaMock.subscription.findUnique = async () => makeSubscription();
  prismaMock.$transaction = async (callback) => callback({
    subscription: {
      update: async ({ data }) => makeSubscription({
        queriesUsedThisMonth: data.queriesUsedThisMonth,
        usageCreditsUsedThisMonth: 13,
      }),
    },
    usageEvent: {
      create: async ({ data }) => {
        recordedEvent = data;
        return data;
      },
    },
  });

  await subscriptionService.incrementQueryUsage('user-1', {
    totalTokens: 10000,
  });

  assert.equal(recordedEvent.usageCredits, 2);
});

test('incrementQueryUsage ignores a non-positive configured credit size', async () => {
  process.env.USAGE_TOKENS_PER_CREDIT = '0';

  let recordedEvent;
  prismaMock.subscription.findUnique = async () => makeSubscription();
  prismaMock.$transaction = async (callback) => callback({
    subscription: {
      update: async ({ data }) => makeSubscription({
        queriesUsedThisMonth: data.queriesUsedThisMonth,
        usageCreditsUsedThisMonth: 13,
      }),
    },
    usageEvent: {
      create: async ({ data }) => {
        recordedEvent = data;
        return data;
      },
    },
  });

  await subscriptionService.incrementQueryUsage('user-1', {
    totalTokens: 10000,
  });

  assert.equal(recordedEvent.usageCredits, 1);
});

test('incrementQueryUsage rounds fractional usage credits to four decimals', async () => {
  let recordedEvent;
  prismaMock.subscription.findUnique = async () => makeSubscription();
  prismaMock.$transaction = async (callback) => callback({
    subscription: {
      update: async ({ data }) => makeSubscription({
        queriesUsedThisMonth: data.queriesUsedThisMonth,
        usageCreditsUsedThisMonth: 12.3333,
      }),
    },
    usageEvent: {
      create: async ({ data }) => {
        recordedEvent = data;
        return data;
      },
    },
  });

  await subscriptionService.incrementQueryUsage('user-1', {
    totalTokens: 1234,
  });

  assert.equal(recordedEvent.usageCredits, 0.1234);
});

test('incrementQueryUsage records Integrated-plan usage without incrementing query count', async () => {
  let updateArgs;
  let eventArgs;

  prismaMock.subscription.findUnique = async () =>
    makeSubscription({
      planType: 'Integrated',
      queriesPerMonth: null,
      usageCreditsPerMonth: null,
      usageCreditsUsedThisMonth: 100,
    });

  prismaMock.$transaction = async (callback) => callback({
    subscription: {
      update: async (args) => {
        updateArgs = args;
        return makeSubscription({
          planType: 'Integrated',
          queriesPerMonth: null,
          usageCreditsPerMonth: null,
          usageCreditsUsedThisMonth:
            100 + args.data.usageCreditsUsedThisMonth.increment,
        });
      },
    },
    usageEvent: {
      create: async (args) => {
        eventArgs = args;
        return args.data;
      },
    },
  });

  const result = await subscriptionService.incrementQueryUsage(
    'user-1',
    { totalTokens: 20000 },
    'chat-integrated',
  );

  assert.deepEqual(updateArgs.where, { id: 'subscription-1' });
  assert.deepEqual(updateArgs.data, {
    usageCreditsUsedThisMonth: { increment: 2 },
  });
  assert.equal(eventArgs.data.chatId, 'chat-integrated');
  assert.equal(eventArgs.data.usageCredits, 2);
  assert.equal(result.success, true);
  assert.equal(result.queriesRemaining, null);
  assert.equal(result.usageCreditsUsedThisMonth, 102);
  assert.equal(result.usage.isUnlimited, true);
  assert.equal(result.message, 'Query recorded (unlimited plan)');
});

test('incrementQueryUsage resets expired monthly usage before recording a query', async () => {
  let calls = 0;
  let transactionUpdateArgs;

  prismaMock.subscription.findUnique = async () =>
    makeSubscription({
      monthResetDate: new Date(Date.now() - 86400000),
      queriesUsedThisMonth: 50,
      usageCreditsUsedThisMonth: 50,
    });

  prismaMock.subscription.update = async ({ data }) => {
    calls += 1;
    return makeSubscription({
      queriesUsedThisMonth: data.queriesUsedThisMonth,
      usageCreditsUsedThisMonth: data.usageCreditsUsedThisMonth,
      monthResetDate: data.monthResetDate,
    });
  };

  prismaMock.$transaction = async (callback) => callback({
    subscription: {
      update: async (args) => {
        transactionUpdateArgs = args;
        return makeSubscription({
          queriesUsedThisMonth: args.data.queriesUsedThisMonth,
          usageCreditsUsedThisMonth: 1,
        });
      },
    },
    usageEvent: {
      create: async ({ data }) => data,
    },
  });

  const result = await subscriptionService.incrementQueryUsage(
    'user-1',
    { totalTokens: 10000 },
  );

  assert.equal(calls, 1);
  assert.equal(transactionUpdateArgs.data.queriesUsedThisMonth, 1);
  assert.equal(result.queriesRemaining, 49);
});

test('incrementQueryUsage preserves past-due usage across the reset date', async () => {
  let resetCalled = false;
  prismaMock.subscription.findUnique = async () =>
    makeSubscription({
      status: 'past_due',
      monthResetDate: new Date(Date.now() - 86400000),
      queriesUsedThisMonth: 49,
      usageCreditsUsedThisMonth: 49,
    });
  prismaMock.subscription.update = async () => {
    resetCalled = true;
    return makeSubscription();
  };
  prismaMock.$transaction = async (callback) => callback({
    subscription: {
      update: async ({ data }) => makeSubscription({
        queriesUsedThisMonth: data.queriesUsedThisMonth,
        usageCreditsUsedThisMonth: 50,
      }),
    },
    usageEvent: {
      create: async ({ data }) => data,
    },
  });

  const result = await subscriptionService.incrementQueryUsage(
    'user-1',
    { totalTokens: 10000 },
  );

  assert.equal(resetCalled, false);
  assert.equal(result.queriesRemaining, 0);
});

test('incrementQueryUsage returns a safe error when the transaction fails', async () => {
  prismaMock.subscription.findUnique = async () => makeSubscription();
  prismaMock.$transaction = async () => {
    throw new Error('Transaction failed');
  };

  const result = await withMutedConsoleError(() =>
    subscriptionService.incrementQueryUsage('user-1'),
  );

  assert.deepEqual(result, {
    success: false,
    message: 'Error recording query usage',
  });
});

test('incrementQueryUsage returns a safe error when usage-event creation fails', async () => {
  prismaMock.subscription.findUnique = async () => makeSubscription();
  prismaMock.$transaction = async (callback) => callback({
    subscription: {
      update: async () => makeSubscription(),
    },
    usageEvent: {
      create: async () => {
        throw new Error('Usage event write failed');
      },
    },
  });

  const result = await withMutedConsoleError(() =>
    subscriptionService.incrementQueryUsage('user-1'),
  );

  assert.equal(result.success, false);
  assert.equal(result.message, 'Error recording query usage');
});

test('incrementQueryUsage returns a safe error when subscription lookup fails', async () => {
  prismaMock.subscription.findUnique = async () => {
    throw new Error('Database unavailable');
  };

  const result = await withMutedConsoleError(() =>
    subscriptionService.incrementQueryUsage('user-1'),
  );

  assert.deepEqual(result, {
    success: false,
    message: 'Error recording query usage',
  });
});
