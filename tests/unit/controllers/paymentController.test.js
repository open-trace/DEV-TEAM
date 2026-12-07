const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const stripeMethods = [
  'createPaymentIntent',
  'confirmPayment',
  'cancelStripeSubscription',
  'upgradeSubscription',
  'verifyWebhookSignature',
  'handleWebhookEvent',
];

const stripeCalls = Object.fromEntries(
  stripeMethods.map((name) => [name, []]),
);

const stripeResults = Object.fromEntries(
  stripeMethods.map((name) => [name, null]),
);

const stripeErrors = Object.fromEntries(
  stripeMethods.map((name) => [name, null]),
);

let subscriptionCalls = [];
let subscriptionResult = null;
let subscriptionError = null;

const stripeServiceMock = Object.fromEntries(
  stripeMethods.map((name) => [
    name,
    (...args) => {
      stripeCalls[name].push(args);

      if (stripeErrors[name]) {
        throw stripeErrors[name];
      }

      return stripeResults[name];
    },
  ]),
);

for (const name of [
  'createPaymentIntent',
  'confirmPayment',
  'cancelStripeSubscription',
  'upgradeSubscription',
  'handleWebhookEvent',
]) {
  stripeServiceMock[name] = async (...args) => {
    stripeCalls[name].push(args);

    if (stripeErrors[name]) {
      throw stripeErrors[name];
    }

    return stripeResults[name];
  };
}

const subscriptionServiceMock = {
  getCurrentSubscription: async (...args) => {
    subscriptionCalls.push(args);

    if (subscriptionError) {
      throw subscriptionError;
    }

    return subscriptionResult;
  },
};

const originalLoad = Module._load;

Module._load = function (request, parent, isMain) {
  if (parent?.filename?.endsWith('/src/controllers/paymentController.js')) {
    if (request === '../services/stripeService') {
      return stripeServiceMock;
    }

    if (request === '../services/subscriptionService') {
      return subscriptionServiceMock;
    }
  }

  return originalLoad.call(this, request, parent, isMain);
};

const paymentController = require('../../../src/controllers/paymentController');

Module._load = originalLoad;

function resetMocks() {
  for (const name of stripeMethods) {
    stripeCalls[name] = [];
    stripeResults[name] = null;
    stripeErrors[name] = null;
  }

  subscriptionCalls = [];
  subscriptionResult = null;
  subscriptionError = null;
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
  body = {},
  user = { id: 'user-1', email: 'user@example.com' },
  headers = {},
  rawBody,
} = {}) {
  return {
    body,
    user,
    headers,
    rawBody,
  };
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

test('exports all expected payment controller handlers', () => {
  assert.deepEqual(Object.keys(paymentController), [
    'createPaymentIntent',
    'confirmPayment',
    'cancelSubscription',
    'upgradeSubscription',
    'handleStripeWebhook',
  ]);

  for (const handler of Object.values(paymentController)) {
    assert.equal(typeof handler, 'function');
  }
});

// -----------------------------------------------------------------------------
// Create payment intent
// -----------------------------------------------------------------------------

test('createPaymentIntent returns 400 when no current subscription exists', async () => {
  subscriptionResult = null;

  const { res } = await invoke(paymentController.createPaymentIntent);

  assert.deepEqual(subscriptionCalls, [['user-1']]);
  assert.equal(stripeCalls.createPaymentIntent.length, 0);
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    error: 'No pending subscription found. Please select a plan first.',
  });
});

test('createPaymentIntent returns 400 when the subscription is not pending', async () => {
  subscriptionResult = {
    status: 'active',
    planType: 'Farmers',
    price: 10,
    billingFrequency: 'monthly',
  };

  const { res } = await invoke(paymentController.createPaymentIntent);

  assert.deepEqual(subscriptionCalls, [['user-1']]);
  assert.equal(stripeCalls.createPaymentIntent.length, 0);
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    error: 'Subscription is already active or cancelled',
  });
});

test('createPaymentIntent passes user and subscription details to Stripe', async () => {
  subscriptionResult = {
    status: 'pending',
    planType: 'Farmers',
    price: 10,
    billingFrequency: 'monthly',
  };

  const paymentDetails = {
    requiresPayment: true,
    clientSecret: 'payment-secret',
    paymentIntentId: 'pi-123',
  };
  stripeResults.createPaymentIntent = paymentDetails;

  const { res } = await invoke(paymentController.createPaymentIntent);

  assert.deepEqual(stripeCalls.createPaymentIntent, [[
    'user-1',
    'user@example.com',
    'Farmers',
    10,
    'monthly',
  ]]);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    message: 'Payment intent created',
    ...paymentDetails,
  });
});

test('createPaymentIntent returns the existing-balance message when payment is not required', async () => {
  subscriptionResult = {
    status: 'pending',
    planType: 'NGOs',
    price: 0,
    billingFrequency: 'monthly',
  };

  const paymentDetails = {
    requiresPayment: false,
    subscriptionId: 'subscription-1',
  };
  stripeResults.createPaymentIntent = paymentDetails;

  const { res } = await invoke(paymentController.createPaymentIntent);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    message: 'Subscription activated from your existing Stripe balance',
    ...paymentDetails,
  });
});

test('createPaymentIntent returns 500 when retrieving the subscription throws', async () => {
  subscriptionError = new Error('Subscription database unavailable');

  const { res } = await withMutedConsoleError(() =>
    invoke(paymentController.createPaymentIntent),
  );

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, {
    error: 'Subscription database unavailable',
  });
  assert.equal(stripeCalls.createPaymentIntent.length, 0);
});

test('createPaymentIntent returns 500 when Stripe payment intent creation throws', async () => {
  subscriptionResult = {
    status: 'pending',
    planType: 'Farmers',
    price: 10,
    billingFrequency: 'monthly',
  };
  stripeErrors.createPaymentIntent = new Error('Stripe unavailable');

  const { res } = await withMutedConsoleError(() =>
    invoke(paymentController.createPaymentIntent),
  );

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, {
    error: 'Stripe unavailable',
  });
});

test('createPaymentIntent uses the fallback error message when an error has no message', async () => {
  subscriptionError = {};

  const { res } = await withMutedConsoleError(() =>
    invoke(paymentController.createPaymentIntent),
  );

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, {
    error: 'Failed to create payment intent',
  });
});

// -----------------------------------------------------------------------------
// Confirm payment
// -----------------------------------------------------------------------------

test('confirmPayment returns 400 when paymentIntentId is missing', async () => {
  const { res } = await invoke(paymentController.confirmPayment);

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    error: 'paymentIntentId is required',
  });
  assert.equal(stripeCalls.confirmPayment.length, 0);
});

test('confirmPayment returns 400 when paymentIntentId is empty', async () => {
  const { res } = await invoke(paymentController.confirmPayment, {
    body: { paymentIntentId: '' },
  });

  assert.equal(res.statusCode, 400);
  assert.equal(stripeCalls.confirmPayment.length, 0);
});

test('confirmPayment passes the user ID and payment intent ID to Stripe', async () => {
  const subscription = {
    id: 'subscription-1',
    status: 'active',
    planType: 'Farmers',
  };
  stripeResults.confirmPayment = subscription;

  const { res } = await invoke(paymentController.confirmPayment, {
    body: { paymentIntentId: 'pi-123' },
  });

  assert.deepEqual(stripeCalls.confirmPayment, [['user-1', 'pi-123']]);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    message: 'Payment confirmed and subscription activated',
    subscription,
  });
});

test('confirmPayment uses the authenticated user ID', async () => {
  stripeResults.confirmPayment = { id: 'subscription-2' };

  await invoke(paymentController.confirmPayment, {
    user: { id: 'another-user', email: 'another@example.com' },
    body: { paymentIntentId: 'pi-456' },
  });

  assert.deepEqual(stripeCalls.confirmPayment, [[
    'another-user',
    'pi-456',
  ]]);
});

test('confirmPayment returns 400 when Stripe confirmation throws', async () => {
  stripeErrors.confirmPayment = new Error('Payment confirmation failed');

  const { res } = await withMutedConsoleError(() =>
    invoke(paymentController.confirmPayment, {
      body: { paymentIntentId: 'pi-123' },
    }),
  );

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    error: 'Payment confirmation failed',
  });
});

test('confirmPayment uses the fallback error message when an error has no message', async () => {
  stripeErrors.confirmPayment = {};

  const { res } = await withMutedConsoleError(() =>
    invoke(paymentController.confirmPayment, {
      body: { paymentIntentId: 'pi-123' },
    }),
  );

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    error: 'Failed to confirm payment',
  });
});

// -----------------------------------------------------------------------------
// Cancel subscription
// -----------------------------------------------------------------------------

test('cancelSubscription passes the authenticated user ID to Stripe', async () => {
  const cancellation = {
    subscriptionId: 'sub-123',
    cancelAtPeriodEnd: true,
  };
  stripeResults.cancelStripeSubscription = cancellation;

  const { res } = await invoke(paymentController.cancelSubscription);

  assert.deepEqual(stripeCalls.cancelStripeSubscription, [['user-1']]);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    message: 'Subscription scheduled to cancel at the end of the current billing period',
    cancellation,
  });
});

test('cancelSubscription uses the authenticated user from the request', async () => {
  stripeResults.cancelStripeSubscription = { cancelled: true };

  await invoke(paymentController.cancelSubscription, {
    user: { id: 'another-user', email: 'another@example.com' },
  });

  assert.deepEqual(stripeCalls.cancelStripeSubscription, [['another-user']]);
});

test('cancelSubscription returns 400 when Stripe cancellation throws', async () => {
  stripeErrors.cancelStripeSubscription = new Error('Cancellation failed');

  const { res } = await withMutedConsoleError(() =>
    invoke(paymentController.cancelSubscription),
  );

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    error: 'Cancellation failed',
  });
});

test('cancelSubscription uses the fallback error message when an error has no message', async () => {
  stripeErrors.cancelStripeSubscription = {};

  const { res } = await withMutedConsoleError(() =>
    invoke(paymentController.cancelSubscription),
  );

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    error: 'Failed to cancel subscription',
  });
});

// -----------------------------------------------------------------------------
// Upgrade subscription
// -----------------------------------------------------------------------------

test('upgradeSubscription returns 400 when planType is missing', async () => {
  const { res } = await invoke(paymentController.upgradeSubscription);

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    error: 'planType is required',
  });
  assert.equal(stripeCalls.upgradeSubscription.length, 0);
});

test('upgradeSubscription returns 400 when planType is not a string', async () => {
  const { res } = await invoke(paymentController.upgradeSubscription, {
    body: { planType: 123 },
  });

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    error: 'planType is required',
  });
  assert.equal(stripeCalls.upgradeSubscription.length, 0);
});

test('upgradeSubscription returns 400 when planType contains only whitespace', async () => {
  const { res } = await invoke(paymentController.upgradeSubscription, {
    body: { planType: '   ' },
  });

  assert.equal(res.statusCode, 400);
  assert.equal(stripeCalls.upgradeSubscription.length, 0);
});

test('upgradeSubscription returns 400 when billingFrequency is not a string', async () => {
  const { res } = await invoke(paymentController.upgradeSubscription, {
    body: {
      planType: 'Farmers',
      billingFrequency: 12,
    },
  });

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    error: 'billingFrequency must be a string',
  });
  assert.equal(stripeCalls.upgradeSubscription.length, 0);
});

test('upgradeSubscription trims planType and billingFrequency before calling Stripe', async () => {
  const result = {
    status: 'active',
    planType: 'Farmers',
  };
  stripeResults.upgradeSubscription = result;

  const { res } = await invoke(paymentController.upgradeSubscription, {
    body: {
      planType: '  Farmers  ',
      billingFrequency: '  monthly  ',
    },
  });

  assert.deepEqual(stripeCalls.upgradeSubscription, [[
    'user-1',
    'Farmers',
    'monthly',
  ]]);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    message: 'Subscription upgraded successfully',
    ...result,
  });
});

test('upgradeSubscription passes undefined billingFrequency when it is omitted', async () => {
  stripeResults.upgradeSubscription = {
    status: 'active',
  };

  const { res } = await invoke(paymentController.upgradeSubscription, {
    body: { planType: 'NGOs' },
  });

  assert.deepEqual(stripeCalls.upgradeSubscription, [[
    'user-1',
    'NGOs',
    undefined,
  ]]);
  assert.equal(res.statusCode, 200);
});

test('upgradeSubscription trims billingFrequency to an empty string when only whitespace is provided', async () => {
  stripeResults.upgradeSubscription = {
    status: 'active',
  };

  await invoke(paymentController.upgradeSubscription, {
    body: {
      planType: 'Farmers',
      billingFrequency: '   ',
    },
  });

  assert.deepEqual(stripeCalls.upgradeSubscription, [[
    'user-1',
    'Farmers',
    '',
  ]]);
});

test('upgradeSubscription returns the pending payment response when Stripe requires payment', async () => {
  const result = {
    status: 'pending_payment',
    paymentIntentId: 'pi-upgrade-123',
    clientSecret: 'upgrade-secret',
  };
  stripeResults.upgradeSubscription = result;

  const { res } = await invoke(paymentController.upgradeSubscription, {
    body: {
      planType: 'Government',
      billingFrequency: 'annual',
    },
  });

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    message: 'Upgrade is pending payment confirmation',
    ...result,
  });
});

test('upgradeSubscription returns the normal success response for other statuses', async () => {
  const result = {
    status: 'active',
    planType: 'NGOs',
  };
  stripeResults.upgradeSubscription = result;

  const { res } = await invoke(paymentController.upgradeSubscription, {
    body: { planType: 'NGOs' },
  });

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    message: 'Subscription upgraded successfully',
    ...result,
  });
});

test('upgradeSubscription returns 400 when Stripe upgrade throws', async () => {
  stripeErrors.upgradeSubscription = new Error('Upgrade unavailable');

  const { res } = await withMutedConsoleError(() =>
    invoke(paymentController.upgradeSubscription, {
      body: { planType: 'Farmers' },
    }),
  );

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    error: 'Upgrade unavailable',
  });
});

test('upgradeSubscription uses the fallback error message when an error has no message', async () => {
  stripeErrors.upgradeSubscription = {};

  const { res } = await withMutedConsoleError(() =>
    invoke(paymentController.upgradeSubscription, {
      body: { planType: 'Farmers' },
    }),
  );

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    error: 'Failed to upgrade subscription',
  });
});

// -----------------------------------------------------------------------------
// Stripe webhook
// -----------------------------------------------------------------------------

test('handleStripeWebhook returns 400 when the raw request body is missing', async () => {
  const { res } = await invoke(paymentController.handleStripeWebhook, {
    headers: { 'stripe-signature': 'stripe-signature' },
  });

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    error: 'No request body received',
  });
  assert.equal(stripeCalls.verifyWebhookSignature.length, 0);
  assert.equal(stripeCalls.handleWebhookEvent.length, 0);
});

test('handleStripeWebhook verifies the signature using the raw body and header signature', async () => {
  const rawBody = Buffer.from('{"type":"payment_intent.succeeded"}');
  const event = {
    id: 'evt-123',
    type: 'payment_intent.succeeded',
  };
  stripeResults.verifyWebhookSignature = event;

  const { res } = await invoke(paymentController.handleStripeWebhook, {
    rawBody,
    headers: { 'stripe-signature': 'signature-123' },
  });

  assert.deepEqual(stripeCalls.verifyWebhookSignature, [[
    rawBody,
    'signature-123',
  ]]);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { received: true });
});

test('handleStripeWebhook processes the verified event', async () => {
  const rawBody = Buffer.from('webhook-payload');
  const event = {
    id: 'evt-456',
    type: 'invoice.paid',
  };
  stripeResults.verifyWebhookSignature = event;

  await invoke(paymentController.handleStripeWebhook, {
    rawBody,
    headers: { 'stripe-signature': 'signature-456' },
  });

  assert.deepEqual(stripeCalls.handleWebhookEvent, [[event]]);
});

test('handleStripeWebhook returns 200 only after event processing succeeds', async () => {
  const rawBody = Buffer.from('webhook-payload');
  stripeResults.verifyWebhookSignature = { type: 'customer.updated' };
  stripeErrors.handleWebhookEvent = new Error('Event processing failed');

  const { res } = await withMutedConsoleError(() =>
    invoke(paymentController.handleStripeWebhook, {
      rawBody,
      headers: { 'stripe-signature': 'signature-789' },
    }),
  );

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    error: 'Event processing failed',
  });
});

test('handleStripeWebhook returns 400 when signature verification throws', async () => {
  const rawBody = Buffer.from('invalid-webhook');
  stripeErrors.verifyWebhookSignature = new Error('Invalid Stripe signature');

  const { res } = await withMutedConsoleError(() =>
    invoke(paymentController.handleStripeWebhook, {
      rawBody,
      headers: { 'stripe-signature': 'invalid-signature' },
    }),
  );

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    error: 'Invalid Stripe signature',
  });
  assert.equal(stripeCalls.handleWebhookEvent.length, 0);
});

test('handleStripeWebhook passes an undefined signature when the header is absent', async () => {
  const rawBody = Buffer.from('webhook-payload');
  stripeResults.verifyWebhookSignature = { type: 'customer.updated' };

  const { res } = await invoke(paymentController.handleStripeWebhook, {
    rawBody,
  });

  assert.deepEqual(stripeCalls.verifyWebhookSignature, [[
    rawBody,
    undefined,
  ]]);
  assert.equal(res.statusCode, 200);
});

test('handleStripeWebhook returns the thrown error message', async () => {
  const rawBody = Buffer.from('webhook-payload');
  stripeErrors.verifyWebhookSignature = new Error('Webhook secret mismatch');

  const { res } = await withMutedConsoleError(() =>
    invoke(paymentController.handleStripeWebhook, {
      rawBody,
      headers: { 'stripe-signature': 'signature' },
    }),
  );

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.error, 'Webhook secret mismatch');
});

test('handleStripeWebhook returns an undefined error value when a thrown error has no message', async () => {
  const rawBody = Buffer.from('webhook-payload');
  stripeErrors.verifyWebhookSignature = {};

  const { res } = await withMutedConsoleError(() =>
    invoke(paymentController.handleStripeWebhook, {
      rawBody,
      headers: { 'stripe-signature': 'signature' },
    }),
  );

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    error: undefined,
  });
});
