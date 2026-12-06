const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const serviceMethods = [
  'getPlans',
  'selectPlan',
  'getCurrentSubscription',
  'isSubscriptionActive',
];

const serviceCalls = Object.fromEntries(
  serviceMethods.map((name) => [name, []]),
);

const serviceResults = Object.fromEntries(
  serviceMethods.map((name) => [name, null]),
);

const serviceErrors = Object.fromEntries(
  serviceMethods.map((name) => [name, null]),
);

const subscriptionServiceMock = Object.fromEntries(
  serviceMethods.map((name) => [
    name,
    async (...args) => {
      serviceCalls[name].push(args);

      if (serviceErrors[name]) {
        throw serviceErrors[name];
      }

      return serviceResults[name];
    },
  ]),
);

const originalLoad = Module._load;

Module._load = function (request, parent, isMain) {
  if (
    parent?.filename?.endsWith('/src/controllers/subscriptionController.js')
    && request === '../services/subscriptionService'
  ) {
    return subscriptionServiceMock;
  }

  return originalLoad.call(this, request, parent, isMain);
};

const subscriptionController = require(
  '../../../src/controllers/subscriptionController',
);

Module._load = originalLoad;

function resetMocks() {
  for (const name of serviceMethods) {
    serviceCalls[name] = [];
    serviceResults[name] = null;
    serviceErrors[name] = null;
  }
}

function makeResponse() {
  return {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

function makeRequest({
  query = {},
  body = {},
  user = { id: 'user-1', email: 'user@example.com' },
} = {}) {
  return { query, body, user };
}

async function invoke(handler, request = {}) {
  const req = makeRequest(request);
  const res = makeResponse();

  await handler(req, res);

  return { req, res };
}

async function withMutedConsoleError(callback) {
  const originalError = console.error;
  console.error = () => {};

  try {
    return await callback();
  } finally {
    console.error = originalError;
  }
}

test.beforeEach(resetMocks);

// -----------------------------------------------------------------------------
// Exported handlers
// -----------------------------------------------------------------------------

test('exports all expected subscription controller handlers', () => {
  assert.deepEqual(Object.keys(subscriptionController), [
    'getPlans',
    'selectPlan',
    'getCurrentSubscription',
    'isSubscriptionActive',
  ]);

  for (const name of serviceMethods) {
    assert.equal(typeof subscriptionController[name], 'function');
  }
});

// -----------------------------------------------------------------------------
// Get subscription plans
// -----------------------------------------------------------------------------

test('getPlans uses USD when no currency is provided', async () => {
  const plans = [{ name: 'Free' }, { name: 'Farmers' }];
  serviceResults.getPlans = plans;

  const { res } = await invoke(subscriptionController.getPlans);

  assert.deepEqual(serviceCalls.getPlans, [['USD']]);
  assert.equal(res.statusCode, 200);
  assert.strictEqual(res.body, plans);
});

test('getPlans trims and uppercases the requested currency', async () => {
  const plans = [{ name: 'Farmers', currency: 'KES' }];
  serviceResults.getPlans = plans;

  const { res } = await invoke(subscriptionController.getPlans, {
    query: { currency: ' kes ' },
  });

  assert.deepEqual(serviceCalls.getPlans, [['KES']]);
  assert.equal(res.statusCode, 200);
  assert.strictEqual(res.body, plans);
});

test('getPlans accepts a valid three-letter currency code', async () => {
  serviceResults.getPlans = [];

  const { res } = await invoke(subscriptionController.getPlans, {
    query: { currency: 'EUR' },
  });

  assert.deepEqual(serviceCalls.getPlans, [['EUR']]);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, []);
});

test('getPlans returns 400 when the currency has an invalid format', async () => {
  const invalidCurrencies = ['KE', 'USDD', '12A', 'K3S', 'KES!'];

  for (const currency of invalidCurrencies) {
    resetMocks();

    const { res } = await invoke(subscriptionController.getPlans, {
      query: { currency },
    });

    assert.equal(res.statusCode, 400, `Expected ${currency} to be rejected`);
    assert.deepEqual(res.body, {
      error: 'Currency must be a valid three-letter code, for example KES or USD',
    });
    assert.deepEqual(serviceCalls.getPlans, []);
  }
});

test('getPlans defaults to USD when currency is not a string', async () => {
  serviceResults.getPlans = [];

  const { res } = await invoke(subscriptionController.getPlans, {
    query: { currency: ['KES'] },
  });

  assert.deepEqual(serviceCalls.getPlans, [['USD']]);
  assert.equal(res.statusCode, 200);
});

test('getPlans returns 400 for an INVALID_CURRENCY_CODE service error', async () => {
  serviceErrors.getPlans = Object.assign(
    new Error('Currency is not supported'),
    { code: 'INVALID_CURRENCY_CODE' },
  );

  const { res } = await withMutedConsoleError(() =>
    invoke(subscriptionController.getPlans, {
      query: { currency: 'KES' },
    }),
  );

  assert.deepEqual(serviceCalls.getPlans, [['KES']]);
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    error: 'Currency is not supported',
  });
});

test('getPlans returns 500 for an unexpected service error', async () => {
  serviceErrors.getPlans = new Error('Database connection failed');

  const { res } = await withMutedConsoleError(() =>
    invoke(subscriptionController.getPlans),
  );

  assert.deepEqual(serviceCalls.getPlans, [['USD']]);
  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, {
    error: 'Failed to retrieve subscription plans',
  });
});

// -----------------------------------------------------------------------------
// Select subscription plan
// -----------------------------------------------------------------------------

test('selectPlan returns 400 when planType is missing', async () => {
  const { res } = await invoke(subscriptionController.selectPlan);

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    error: 'Plan type is required',
  });
  assert.deepEqual(serviceCalls.selectPlan, []);
});

test('selectPlan returns 400 when planType is not a string', async () => {
  const invalidPlanTypes = [null, 123, {}, []];

  for (const planType of invalidPlanTypes) {
    resetMocks();

    const { res } = await invoke(subscriptionController.selectPlan, {
      body: { planType },
    });

    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.body, {
      error: 'Plan type is required',
    });
    assert.deepEqual(serviceCalls.selectPlan, []);
  }
});

test('selectPlan returns 400 when planType contains only whitespace', async () => {
  const { res } = await invoke(subscriptionController.selectPlan, {
    body: { planType: '   ' },
  });

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    error: 'Plan type is required',
  });
  assert.deepEqual(serviceCalls.selectPlan, []);
});

test('selectPlan returns 400 when billingFrequency is not a string', async () => {
  const invalidFrequencies = [null, 123, {}, []];

  for (const billingFrequency of invalidFrequencies) {
    resetMocks();

    const { res } = await invoke(subscriptionController.selectPlan, {
      body: {
        planType: 'Farmers',
        billingFrequency,
      },
    });

    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.body, {
      error: 'Billing frequency must be a string',
    });
    assert.deepEqual(serviceCalls.selectPlan, []);
  }
});

test('selectPlan trims planType and billingFrequency before calling the service', async () => {
  const subscription = {
    id: 'subscription-1',
    planType: 'Farmers',
    billingFrequency: 'monthly',
    status: 'pending',
  };
  serviceResults.selectPlan = subscription;

  const { res } = await invoke(subscriptionController.selectPlan, {
    body: {
      planType: ' Farmers ',
      billingFrequency: ' monthly ',
    },
  });

  assert.deepEqual(serviceCalls.selectPlan, [
    ['user-1', 'Farmers', 'monthly'],
  ]);
  assert.equal(res.statusCode, 201);
  assert.deepEqual(res.body, {
    message: 'Plan selected successfully. Please complete payment.',
    subscription,
  });
});

test('selectPlan passes undefined billingFrequency when it is omitted', async () => {
  const subscription = {
    id: 'subscription-1',
    planType: 'Farmers',
    status: 'pending',
  };
  serviceResults.selectPlan = subscription;

  const { res } = await invoke(subscriptionController.selectPlan, {
    body: { planType: 'Farmers' },
  });

  assert.deepEqual(serviceCalls.selectPlan, [
    ['user-1', 'Farmers', undefined],
  ]);
  assert.equal(res.statusCode, 201);
});

test('selectPlan uses the authenticated user ID', async () => {
  serviceResults.selectPlan = {
    id: 'subscription-1',
    planType: 'Farmers',
    status: 'pending',
  };

  await invoke(subscriptionController.selectPlan, {
    body: { planType: 'Farmers' },
    user: { id: 'another-user' },
  });

  assert.deepEqual(serviceCalls.selectPlan, [
    ['another-user', 'Farmers', undefined],
  ]);
});

test('selectPlan returns the Free plan activation message for an active Free plan', async () => {
  const subscription = {
    id: 'subscription-1',
    planType: 'Free',
    status: 'active',
  };
  serviceResults.selectPlan = subscription;

  const { res } = await invoke(subscriptionController.selectPlan, {
    body: { planType: 'Free' },
  });

  assert.equal(res.statusCode, 201);
  assert.deepEqual(res.body, {
    message: 'Free plan activated successfully.',
    subscription,
  });
});

test('selectPlan uses the payment message when the Free plan is not active', async () => {
  const subscription = {
    id: 'subscription-1',
    planType: 'Free',
    status: 'pending',
  };
  serviceResults.selectPlan = subscription;

  const { res } = await invoke(subscriptionController.selectPlan, {
    body: { planType: 'Free' },
  });

  assert.equal(res.statusCode, 201);
  assert.deepEqual(res.body, {
    message: 'Plan selected successfully. Please complete payment.',
    subscription,
  });
});

test('selectPlan returns 400 for an invalid plan type service error', async () => {
  serviceErrors.selectPlan = new Error('Invalid plan type: Unknown');

  const { res } = await invoke(subscriptionController.selectPlan, {
    body: { planType: 'Unknown' },
  });

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    error: 'Invalid plan type: Unknown',
  });
});

test('selectPlan returns 400 for an invalid billing frequency service error', async () => {
  serviceErrors.selectPlan = new Error('Invalid billing frequency: weekly');

  const { res } = await invoke(subscriptionController.selectPlan, {
    body: {
      planType: 'Farmers',
      billingFrequency: 'weekly',
    },
  });

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    error: 'Invalid billing frequency: weekly',
  });
});

test('selectPlan returns 400 when the user already has an active subscription', async () => {
  serviceErrors.selectPlan = new Error(
    'User already have an active subscription',
  );

  const { res } = await invoke(subscriptionController.selectPlan, {
    body: { planType: 'Farmers' },
  });

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    error: 'User already have an active subscription',
  });
});

test('selectPlan returns 400 for a past-due subscription service error', async () => {
  serviceErrors.selectPlan = new Error(
    'User has a past-due subscription',
  );

  const { res } = await invoke(subscriptionController.selectPlan, {
    body: { planType: 'Farmers' },
  });

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    error: 'User has a past-due subscription',
  });
});

test('selectPlan returns 500 and includes the error message for an unexpected error', async () => {
  serviceErrors.selectPlan = new Error('Database connection failed');

  const { res } = await withMutedConsoleError(() =>
    invoke(subscriptionController.selectPlan, {
      body: { planType: 'Farmers' },
    }),
  );

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, {
    error: 'Failed to select plan',
    details: 'Database connection failed',
  });
});

// -----------------------------------------------------------------------------
// Get current subscription
// -----------------------------------------------------------------------------

test('getCurrentSubscription returns the authenticated user subscription', async () => {
  const subscription = {
    id: 'subscription-1',
    userId: 'user-1',
    planType: 'Farmers',
    status: 'active',
  };
  serviceResults.getCurrentSubscription = subscription;

  const { res } = await invoke(
    subscriptionController.getCurrentSubscription,
  );

  assert.deepEqual(serviceCalls.getCurrentSubscription, [['user-1']]);
  assert.equal(res.statusCode, 200);
  assert.strictEqual(res.body, subscription);
});

test('getCurrentSubscription returns 404 when no subscription exists', async () => {
  serviceResults.getCurrentSubscription = null;

  const { res } = await invoke(
    subscriptionController.getCurrentSubscription,
  );

  assert.deepEqual(serviceCalls.getCurrentSubscription, [['user-1']]);
  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.body, {
    error: 'No subscription found. Please select a plan.',
  });
});

test('getCurrentSubscription returns 500 when the service throws', async () => {
  serviceErrors.getCurrentSubscription = new Error(
    'Database connection failed',
  );

  const { res } = await withMutedConsoleError(() =>
    invoke(subscriptionController.getCurrentSubscription),
  );

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, {
    error: 'Failed to retrieve subscription',
  });
});

// -----------------------------------------------------------------------------
// Check subscription status
// -----------------------------------------------------------------------------

test('isSubscriptionActive returns true when the subscription is active', async () => {
  serviceResults.isSubscriptionActive = true;

  const { res } = await invoke(
    subscriptionController.isSubscriptionActive,
  );

  assert.deepEqual(serviceCalls.isSubscriptionActive, [['user-1']]);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { isActive: true });
});

test('isSubscriptionActive returns false when the subscription is inactive', async () => {
  serviceResults.isSubscriptionActive = false;

  const { res } = await invoke(
    subscriptionController.isSubscriptionActive,
  );

  assert.deepEqual(serviceCalls.isSubscriptionActive, [['user-1']]);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { isActive: false });
});

test('isSubscriptionActive returns 500 when the service throws', async () => {
  serviceErrors.isSubscriptionActive = new Error(
    'Database connection failed',
  );

  const { res } = await withMutedConsoleError(() =>
    invoke(subscriptionController.isSubscriptionActive),
  );

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, {
    error: 'Failed to check subscription status',
  });
});
