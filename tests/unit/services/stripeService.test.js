// Unit tests for the Stripe service.
// All Stripe, Prisma, subscription configuration, and email dependencies are mocked.

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const originalLoad = Module._load;
const originalEnv = { ...process.env };

const servicePath = require.resolve('../../../src/services/stripeService');

let stripeService;
let stripeMock;
let prismaMock;
let subscriptionServiceMock;
let emailMock;
let calls;
let consoleLogs;
let consoleErrors;
let consoleWarnings;
let originalConsoleLog;
let originalConsoleError;
let originalConsoleWarn;
let stripeSubscription;
let localSubscription;
let updatedSubscription;
let userRecord;
let paymentIntent;
let invoice;
let webhookEvent;
let webhookError;
let signatureError;
let prismaFindError;
let prismaUpdateError;
let subscriptionCreateError;
let subscriptionUpdateError;
let subscriptionCancelError;
let customerCreateError;
let productCreateError;
let priceCreateError;
let paymentIntentRetrieveError;
let invoiceRetrieveError;
let productList;
let priceList;
let planDetails;
let planConfigs;

const makePlanConfig = (planType) => {
  const plans = {
    Free: {
      name: 'Free',
      price: 0,
      queriesPerMonth: 5,
      usageCreditsPerMonth: 5
    },
    Farmers: {
      name: 'Farmers',
      price: 2.99,
      queriesPerMonth: 50,
      usageCreditsPerMonth: 50
    },
    Government: {
      name: 'Government',
      price: 9.99,
      queriesPerMonth: 200,
      usageCreditsPerMonth: 200
    },
    NGOs: {
      name: 'NGOs',
      price: 14.99,
      queriesPerMonth: 400,
      usageCreditsPerMonth: 400
    },
    Agribusinesses: {
      name: 'Agribusinesses',
      price: 24.99,
      queriesPerMonth: 800,
      usageCreditsPerMonth: 800
    },
    Integrated: {
      name: 'Integrated',
      price: 39.99,
      queriesPerMonth: null,
      usageCreditsPerMonth: null
    }
  };

  return plans[planType] ? { ...plans[planType] } : null;
};

const makeBillingOption = (planType, frequency = 'monthly', priceOverride) => {
  const config = makePlanConfig(planType);

  if (!config) {
    return null;
  }

  const frequencies = {
    monthly: {
      label: 'Monthly',
      interval: 'month',
      intervalCount: 1,
      billingPeriodMonths: 1
    },
    quarterly: {
      label: 'Quarterly',
      interval: 'month',
      intervalCount: 3,
      billingPeriodMonths: 3
    },
    yearly: {
      label: 'Yearly',
      interval: 'year',
      intervalCount: 1,
      billingPeriodMonths: 12
    }
  };

  if (!frequencies[frequency]) {
    throw new Error(`Invalid billing frequency: ${frequency}`);
  }

  let price = config.price;

  if (frequency === 'quarterly' && price > 0) {
    price = Math.round(price * 3 * 0.9 * 100) / 100;
  }

  if (frequency === 'yearly' && price > 0) {
    price = Math.round(price * 10 * 100) / 100;
  }

  return {
    billingFrequency: frequency,
    ...frequencies[frequency],
    price: typeof priceOverride === 'number' ? priceOverride : price
  };
};

const makeStripePlan = (
  planType = 'Farmers',
  frequency = 'monthly',
  priceAmount = 299,
  options = {}
) => ({
  id: options.id || 'sub_stripe_123',
  status: options.status || 'active',
  customer: options.customer || 'cus_test_123',
  cancel_at_period_end: options.cancelAtPeriodEnd || false,
  current_period_end: options.currentPeriodEnd || 1800000000,
  ended_at: options.endedAt,
  latest_invoice: options.latestInvoice || null,
  pending_update: options.pendingUpdate,
  items: {
    data: [
      {
        id: 'si_test_123',
        current_period_end: options.itemPeriodEnd || 1800000000,
        price: {
          id: `price_${planType.toLowerCase()}_${frequency}`,
          unit_amount: priceAmount,
          currency: 'usd',
          recurring: {
            interval: frequency === 'yearly' ? 'year' : 'month',
            interval_count: frequency === 'quarterly' ? 3 : 1
          },
          metadata: { billingFrequency: frequency },
          product: {
            id: `prod_${planType.toLowerCase()}`,
            metadata: { planType }
          }
        }
      }
    ]
  }
});

const makeLocalSubscription = (overrides = {}) => ({
  id: 'local-sub-123',
  userId: 'user-123',
  planType: 'Farmers',
  billingFrequency: 'monthly',
  price: 2.99,
  status: 'active',
  stripeCustomerId: 'cus_test_123',
  stripeSubscriptionId: 'sub_stripe_123',
  queriesPerMonth: 50,
  usageCreditsPerMonth: 50,
  queriesUsedThisMonth: 12,
  usageCreditsUsedThisMonth: 8,
  renewalDate: new Date('2027-01-01T00:00:00.000Z'),
  expiryDate: null,
  ...overrides
});

const makePaymentInvoice = (options = {}) => ({
  id: options.id || 'in_test_123',
  amount_due: options.amountDue ?? 299,
  payment_intent: options.paymentIntent || {
    id: 'pi_test_123',
    client_secret: 'pi_test_123_secret_test_secret'
  },
  confirmation_secret: options.confirmationSecret
});

const makeStripeError = (message, code) => {
  const error = new Error(message);
  if (code) error.code = code;
  return error;
};

const resetEnvironment = () => {
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) {
      delete process.env[key];
    }
  }

  for (const [key, value] of Object.entries(originalEnv)) {
    process.env[key] = value;
  }

  process.env.STRIPE_SECRET_KEY = 'sk_test_mock_key';
  process.env.STRIPE_PUBLISHABLE_KEY = 'pk_test_mock_key';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_mock_key';
};

const loadStripeService = () => {
  delete require.cache[servicePath];

  Module._load = function (request, parent, isMain) {
    if (request === 'stripe' && parent?.filename === servicePath) {
      return () => stripeMock;
    }

    if (
      request === '../utils/prismaClient' &&
      parent?.filename === servicePath
    ) {
      return prismaMock;
    }

    if (
      request === './subscriptionService' &&
      parent?.filename === servicePath
    ) {
      return subscriptionServiceMock;
    }

    if (
      request === './emailService' &&
      parent?.filename === servicePath
    ) {
      return emailMock;
    }

    return originalLoad.call(this, request, parent, isMain);
  };

  try {
    stripeService = require(servicePath);
  } finally {
    Module._load = originalLoad;
  }

  return stripeService;
};

const setWebhook = (type, object) => {
  webhookEvent = {
    type,
    data: { object }
  };
};

test.beforeEach(() => {
  resetEnvironment();

  calls = {
    productsList: [],
    productsCreate: [],
    productsRetrieve: [],
    pricesList: [],
    pricesCreate: [],
    pricesRetrieve: [],
    customersCreate: [],
    subscriptionsCreate: [],
    subscriptionsRetrieve: [],
    subscriptionsUpdate: [],
    subscriptionsCancel: [],
    paymentIntentsRetrieve: [],
    invoicesRetrieve: [],
    webhookConstructEvent: [],
    subscriptionFindUnique: [],
    subscriptionUpdate: [],
    userFindUnique: [],
    emails: []
  };

  consoleLogs = [];
  consoleErrors = [];
  consoleWarnings = [];

  originalConsoleLog = console.log;
  originalConsoleError = console.error;
  originalConsoleWarn = console.warn;

  console.log = (...args) => consoleLogs.push(args);
  console.error = (...args) => consoleErrors.push(args);
  console.warn = (...args) => consoleWarnings.push(args);

  localSubscription = makeLocalSubscription();
  updatedSubscription = null;
  userRecord = {
    id: 'user-123',
    email: 'user@example.com',
    name: 'Test User'
  };

  paymentIntent = {
    id: 'pi_test_123',
    status: 'succeeded',
    subscription: 'sub_stripe_123'
  };

  invoice = makePaymentInvoice();
  stripeSubscription = makeStripePlan();
  webhookEvent = null;

  webhookError = null;
  signatureError = null;
  prismaFindError = null;
  prismaUpdateError = null;
  subscriptionCreateError = null;
  subscriptionUpdateError = null;
  subscriptionCancelError = null;
  customerCreateError = null;
  productCreateError = null;
  priceCreateError = null;
  paymentIntentRetrieveError = null;
  invoiceRetrieveError = null;

  productList = [
    {
      id: 'prod_farmers',
      name: 'Ask ADZA - Farmers Plan',
      metadata: { planType: 'Farmers' }
    }
  ];

  priceList = [
    {
      id: 'price_farmers_monthly',
      unit_amount: 299,
      currency: 'usd',
      recurring: { interval: 'month', interval_count: 1 },
      metadata: {
        planType: 'Farmers',
        billingFrequency: 'monthly'
      }
    }
  ];

  planDetails = null;
  planConfigs = {};

  prismaMock = {
    subscription: {
      findUnique: async (args) => {
        calls.subscriptionFindUnique.push(args);

        if (prismaFindError) throw prismaFindError;

        return localSubscription;
      },

      update: async (args) => {
        calls.subscriptionUpdate.push(args);

        if (prismaUpdateError) throw prismaUpdateError;

        updatedSubscription = {
          ...(localSubscription || {}),
          ...args.data
        };

        return updatedSubscription;
      }
    },

    user: {
      findUnique: async (args) => {
        calls.userFindUnique.push(args);
        return userRecord;
      }
    }
  };

  subscriptionServiceMock = {
    getBillingOption: (planType, frequency) =>
      makeBillingOption(planType, frequency),

    getPlanConfig: (planType) =>
      planConfigs[planType] || makePlanConfig(planType),

    getNextMonthResetDate: () =>
      new Date('2027-01-01T00:00:00.000Z')
  };

  emailMock = {
    sendSubscriptionChangedEmail: async (payload) => {
      calls.emails.push({ type: 'changed', payload });
    },

    sendSubscriptionCancelledEmail: async (payload) => {
      calls.emails.push({ type: 'cancelled', payload });
    },

    sendSubscriptionEndedEmail: async (payload) => {
      calls.emails.push({ type: 'ended', payload });
    },

    sendPaymentMethodAddedEmail: async (payload) => {
      calls.emails.push({ type: 'payment-method', payload });
    }
  };

  stripeMock = {
    products: {
      list: async (args) => {
        calls.productsList.push(args);
        return { data: productList };
      },

      create: async (args) => {
        calls.productsCreate.push(args);
        if (productCreateError) throw productCreateError;

        return {
          id: 'prod_created_123',
          metadata: args.metadata,
          ...args
        };
      },

      retrieve: async (id) => {
        calls.productsRetrieve.push(id);
        return {
          id,
          metadata: { planType: 'Farmers' }
        };
      }
    },

    prices: {
      list: async (args) => {
        calls.pricesList.push(args);
        return { data: priceList };
      },

      create: async (args) => {
        calls.pricesCreate.push(args);
        if (priceCreateError) throw priceCreateError;

        return {
          id: 'price_created_123',
          ...args
        };
      },

      retrieve: async (id) => {
        calls.pricesRetrieve.push(id);
        return {
          id,
          unit_amount: 999,
          currency: 'usd',
          recurring: { interval: 'month', interval_count: 1 },
          metadata: { billingFrequency: 'monthly' },
          product: {
            id: 'prod_farmers',
            metadata: { planType: 'Government' }
          }
        };
      }
    },

    customers: {
      create: async (args) => {
        calls.customersCreate.push(args);
        if (customerCreateError) throw customerCreateError;
        return { id: 'cus_created_123' };
      }
    },

    subscriptions: {
      create: async (args) => {
        calls.subscriptionsCreate.push(args);
        if (subscriptionCreateError) throw subscriptionCreateError;
        return stripeSubscription;
      },

      retrieve: async (id, args) => {
        calls.subscriptionsRetrieve.push({ id, args });
        return stripeSubscription;
      },

      update: async (id, args) => {
        calls.subscriptionsUpdate.push({ id, args });
        if (subscriptionUpdateError) throw subscriptionUpdateError;

        return {
          ...stripeSubscription,
          ...args,
          id,
          pending_update: stripeSubscription.pending_update
        };
      },

      cancel: async (id) => {
        calls.subscriptionsCancel.push(id);
        if (subscriptionCancelError) throw subscriptionCancelError;

        return {
          id,
          status: 'canceled',
          ended_at: 1800000000
        };
      }
    },

    paymentIntents: {
      retrieve: async (id) => {
        calls.paymentIntentsRetrieve.push(id);
        if (paymentIntentRetrieveError) throw paymentIntentRetrieveError;
        return paymentIntent;
      }
    },

    invoices: {
      retrieve: async (id, args) => {
        calls.invoicesRetrieve.push({ id, args });
        if (invoiceRetrieveError) throw invoiceRetrieveError;
        return invoice;
      }
    },

    webhooks: {
      constructEvent: (body, signature, secret) => {
        calls.webhookConstructEvent.push({ body, signature, secret });

        if (signatureError) throw signatureError;

        return {
          id: 'evt_test_123',
          type: 'payment_intent.succeeded',
          data: { object: {} }
        };
      }
    }
  };

  loadStripeService();
});

test.afterEach(() => {
  Module._load = originalLoad;
  delete require.cache[servicePath];

  console.log = originalConsoleLog;
  console.error = originalConsoleError;
  console.warn = originalConsoleWarn;

  resetEnvironment();
});

// -----------------------------------------------------------------------------
// createPaymentIntent
// -----------------------------------------------------------------------------

test('createPaymentIntent creates a customer when the account has none', async () => {
  localSubscription = makeLocalSubscription({
    stripeCustomerId: null,
    stripeSubscriptionId: null
  });
  stripeSubscription = makeStripePlan('Farmers', 'monthly', 299, {
    status: 'incomplete',
    latestInvoice: makePaymentInvoice()
  });

  const result = await stripeService.createPaymentIntent(
    'user-123',
    'user@example.com',
    'Farmers',
    2.99
  );

  assert.equal(result.status, 'requires_payment');
  assert.equal(result.requiresPayment, true);
  assert.equal(result.stripeCustomerId, 'cus_created_123');
  assert.equal(result.stripeSubscriptionId, 'sub_stripe_123');
  assert.equal(result.clientSecret, 'pi_test_123_secret_test_secret');
  assert.equal(result.paymentIntentId, 'pi_test_123');
  assert.equal(result.publishableKey, 'pk_test_mock_key');

  assert.equal(calls.customersCreate.length, 1);
  assert.equal(calls.subscriptionsCreate.length, 1);
  assert.equal(calls.subscriptionUpdate.length, 1);
});

test('createPaymentIntent reuses an existing Stripe customer', async () => {
  const result = await stripeService.createPaymentIntent(
    'user-123',
    'user@example.com',
    'Farmers',
    2.99
  );

  assert.equal(result.stripeCustomerId, 'cus_test_123');
  assert.equal(calls.customersCreate.length, 0);
});

test('createPaymentIntent reuses an existing matching product and price', async () => {
  await stripeService.createPaymentIntent(
    'user-123',
    'user@example.com',
    'Farmers',
    2.99
  );

  assert.equal(calls.productsCreate.length, 0);
  assert.equal(calls.pricesCreate.length, 0);
  assert.equal(calls.productsList.length, 1);
  assert.equal(calls.pricesList.length, 1);

  assert.equal(
    calls.subscriptionsCreate[0].items[0].price,
    'price_farmers_monthly'
  );
});

test('createPaymentIntent creates a product when no matching product exists', async () => {
  productList = [];

  await stripeService.createPaymentIntent(
    'user-123',
    'user@example.com',
    'Government',
    9.99
  );

  assert.equal(calls.productsCreate.length, 1);
  assert.equal(calls.productsCreate[0].metadata.planType, 'Government');
});

test('createPaymentIntent creates a price when no matching price exists', async () => {
  priceList = [];

  await stripeService.createPaymentIntent(
    'user-123',
    'user@example.com',
    'Farmers',
    2.99
  );

  assert.equal(calls.pricesCreate.length, 1);
  assert.equal(calls.pricesCreate[0].unit_amount, 299);
  assert.equal(calls.pricesCreate[0].currency, 'usd');
  assert.deepEqual(calls.pricesCreate[0].recurring, {
    interval: 'month',
    interval_count: 1
  });
});

test('createPaymentIntent creates a quarterly recurring price', async () => {
  priceList = [];

  await stripeService.createPaymentIntent(
    'user-123',
    'user@example.com',
    'Farmers',
    8.07,
    'quarterly'
  );

  assert.equal(calls.pricesCreate[0].unit_amount, 807);
  assert.equal(calls.pricesCreate[0].recurring.interval, 'month');
  assert.equal(calls.pricesCreate[0].recurring.interval_count, 3);
  assert.equal(calls.pricesCreate[0].metadata.billingFrequency, 'quarterly');
});

test('createPaymentIntent creates a yearly recurring price', async () => {
  priceList = [];

  await stripeService.createPaymentIntent(
    'user-123',
    'user@example.com',
    'Farmers',
    29.9,
    'yearly'
  );

  assert.equal(calls.pricesCreate[0].unit_amount, 2990);
  assert.equal(calls.pricesCreate[0].recurring.interval, 'year');
  assert.equal(calls.pricesCreate[0].recurring.interval_count, 1);
});

test('createPaymentIntent uses the supplied price override', async () => {
  priceList = [];

  await stripeService.createPaymentIntent(
    'user-123',
    'user@example.com',
    'Farmers',
    4.25
  );

  assert.equal(calls.pricesCreate[0].unit_amount, 425);
});

test('createPaymentIntent returns payment details from confirmation_secret', async () => {
  stripeSubscription = makeStripePlan('Farmers', 'monthly', 299, {
    status: 'incomplete',
    latestInvoice: {
      id: 'in_test_123',
      amount_due: 299,
      payment_intent: null,
      confirmation_secret: {
        client_secret: 'pi_confirm_secret_test'
      }
    }
  });

  const result = await stripeService.createPaymentIntent(
    'user-123',
    'user@example.com',
    'Farmers',
    2.99
  );

  assert.equal(result.clientSecret, 'pi_confirm_secret_test');
  assert.equal(result.paymentIntentId, 'pi_confirm');
});

test('createPaymentIntent retrieves invoice details when only an invoice ID is returned', async () => {
  stripeSubscription = makeStripePlan('Farmers', 'monthly', 299, {
    status: 'incomplete',
    latestInvoice: 'in_test_123'
  });

  const result = await stripeService.createPaymentIntent(
    'user-123',
    'user@example.com',
    'Farmers',
    2.99
  );

  assert.equal(result.clientSecret, 'pi_test_123_secret_test_secret');
  assert.equal(calls.invoicesRetrieve.length, 1);
  assert.equal(calls.invoicesRetrieve[0].id, 'in_test_123');
});

test('createPaymentIntent activates a subscription already settled without payment', async () => {
  stripeSubscription = makeStripePlan('Farmers', 'monthly', 299, {
    status: 'active',
    latestInvoice: { id: 'in_paid', amount_due: 0 }
  });

  const result = await stripeService.createPaymentIntent(
    'user-123',
    'user@example.com',
    'Farmers',
    2.99
  );

  assert.equal(result.status, 'activated');
  assert.equal(result.requiresPayment, false);
  assert.equal(result.stripeSubscriptionId, 'sub_stripe_123');
  assert.equal(calls.subscriptionUpdate.length, 2);
  assert.equal(updatedSubscription.status, 'active');
});

test('createPaymentIntent rejects an invalid billing frequency', async () => {
  await assert.rejects(
    stripeService.createPaymentIntent(
      'user-123',
      'user@example.com',
      'Farmers',
      2.99,
      'weekly'
    ),
    /Failed to create payment intent: Invalid billing frequency/
  );
});

test('createPaymentIntent rejects an unknown plan', async () => {
  await assert.rejects(
    stripeService.createPaymentIntent(
      'user-123',
      'user@example.com',
      'UnknownPlan',
      10
    ),
    /Failed to create payment intent: Invalid plan type/
  );
});

test('createPaymentIntent wraps Stripe customer creation errors', async () => {
  customerCreateError = new Error('customer unavailable');
  localSubscription = makeLocalSubscription({ stripeCustomerId: null });

  await assert.rejects(
    stripeService.createPaymentIntent(
      'user-123',
      'user@example.com',
      'Farmers',
      2.99
    ),
    /Failed to create payment intent: customer unavailable/
  );
});

test('createPaymentIntent wraps Stripe subscription creation errors', async () => {
  subscriptionCreateError = new Error('subscription unavailable');

  await assert.rejects(
    stripeService.createPaymentIntent(
      'user-123',
      'user@example.com',
      'Farmers',
      2.99
    ),
    /Failed to create payment intent: subscription unavailable/
  );
});

test('createPaymentIntent rejects when Stripe provides no payment details', async () => {
  stripeSubscription = makeStripePlan('Farmers', 'monthly', 299, {
    status: 'incomplete',
    latestInvoice: { id: 'in_empty', amount_due: 299, payment_intent: null }
  });
  invoice = { id: 'in_empty', amount_due: 299, payment_intent: null };

  // Avoid waiting through the polling retries.
  const originalSetTimeout = global.setTimeout;
  global.setTimeout = (callback) => originalSetTimeout(callback, 0);

  try {
    await assert.rejects(
      stripeService.createPaymentIntent(
        'user-123',
        'user@example.com',
        'Farmers',
        2.99
      ),
      /Failed to create payment intent: Stripe did not create invoice payment details/
    );
  } finally {
    global.setTimeout = originalSetTimeout;
  }
});

// -----------------------------------------------------------------------------
// confirmPayment
// -----------------------------------------------------------------------------

test('confirmPayment activates a pending subscription after successful payment', async () => {
  localSubscription = makeLocalSubscription({ status: 'pending' });

  const result = await stripeService.confirmPayment('user-123', 'pi_test_123');

  assert.equal(result.status, 'active');
  assert.equal(result.planType, 'Farmers');
  assert.equal(calls.paymentIntentsRetrieve[0], 'pi_test_123');
  assert.equal(calls.subscriptionsRetrieve.length, 1);
});

test('confirmPayment rejects when the subscription does not exist', async () => {
  localSubscription = null;

  await assert.rejects(
    stripeService.confirmPayment('user-123', 'pi_test_123'),
    /Failed to confirm payment: Subscription not found/
  );
});

test('confirmPayment rejects when the payment has not succeeded', async () => {
  paymentIntent = { id: 'pi_test_123', status: 'requires_payment_method' };

  await assert.rejects(
    stripeService.confirmPayment('user-123', 'pi_test_123'),
    /Failed to confirm payment: Payment not successful: requires_payment_method/
  );
});

test('confirmPayment rejects when a webhook has already activated the subscription', async () => {
  localSubscription = makeLocalSubscription({ status: 'active' });

  await assert.rejects(
    stripeService.confirmPayment('user-123', 'pi_test_123'),
    /Failed to confirm payment: Subscription already activated by webhook/
  );
});

test('confirmPayment permits a Free account with a Stripe subscription ID to activate', async () => {
  localSubscription = makeLocalSubscription({
    planType: 'Free',
    price: 0,
    status: 'active',
    stripeSubscriptionId: 'sub_stripe_123'
  });

  const result = await stripeService.confirmPayment('user-123', 'pi_test_123');

  assert.equal(result.planType, 'Farmers');
  assert.equal(result.status, 'active');
});

test('confirmPayment wraps payment retrieval errors', async () => {
  paymentIntentRetrieveError = new Error('payment lookup failed');

  await assert.rejects(
    stripeService.confirmPayment('user-123', 'pi_test_123'),
    /Failed to confirm payment: payment lookup failed/
  );
});

// -----------------------------------------------------------------------------
// cancelStripeSubscription
// -----------------------------------------------------------------------------

test('cancelStripeSubscription schedules cancellation at period end', async () => {
  const result = await stripeService.cancelStripeSubscription('user-123');

  assert.equal(result.cancelAtPeriodEnd, true);
  assert.ok(result.expiresAt instanceof Date);
  assert.equal(calls.subscriptionsUpdate.length, 1);
  assert.equal(calls.subscriptionsUpdate[0].args.cancel_at_period_end, true);
  assert.equal(calls.emails.length, 1);
  assert.equal(calls.emails[0].type, 'cancelled');
});

test('cancelStripeSubscription rejects when no local subscription exists', async () => {
  localSubscription = null;

  await assert.rejects(
    stripeService.cancelStripeSubscription('user-123'),
    /Failed to cancel subscription: No subscription found/
  );
});

test('cancelStripeSubscription rejects cancellation of the Free plan', async () => {
  localSubscription = makeLocalSubscription({
    planType: 'Free',
    price: 0
  });

  await assert.rejects(
    stripeService.cancelStripeSubscription('user-123'),
    /Free plan cannot be cancelled/
  );
});

test('cancelStripeSubscription rejects a paid plan without a Stripe subscription ID', async () => {
  localSubscription = makeLocalSubscription({ stripeSubscriptionId: null });

  await assert.rejects(
    stripeService.cancelStripeSubscription('user-123'),
    /Paid subscription requires Stripe ID/
  );
});

test('cancelStripeSubscription rejects a subscription already marked cancelled', async () => {
  localSubscription = makeLocalSubscription({ status: 'cancelled' });

  await assert.rejects(
    stripeService.cancelStripeSubscription('user-123'),
    /Subscription already cancelled/
  );
});

test('cancelStripeSubscription immediately cancels a past-due subscription', async () => {
  localSubscription = makeLocalSubscription({ status: 'past_due' });

  const result = await stripeService.cancelStripeSubscription('user-123');

  assert.equal(result.cancelAtPeriodEnd, false);
  assert.equal(calls.subscriptionsCancel.length, 1);
  assert.equal(calls.subscriptionsUpdate.length, 0);
  assert.equal(updatedSubscription.planType, 'Free');
  assert.equal(updatedSubscription.stripeSubscriptionId, null);
  assert.equal(calls.emails[0].payload.endsImmediately, true);
});

test('cancelStripeSubscription does not repeat a cancellation already scheduled in Stripe', async () => {
  stripeSubscription = makeStripePlan('Farmers', 'monthly', 299, {
    cancelAtPeriodEnd: true
  });

  const result = await stripeService.cancelStripeSubscription('user-123');

  assert.equal(result.cancelAtPeriodEnd, true);
  assert.equal(calls.subscriptionsUpdate.length, 0);
  assert.equal(calls.emails.length, 0);
});

test('cancelStripeSubscription wraps Stripe cancellation errors', async () => {
  subscriptionUpdateError = new Error('Stripe update failed');

  await assert.rejects(
    stripeService.cancelStripeSubscription('user-123'),
    /Failed to cancel subscription: Stripe update failed/
  );
});

// -----------------------------------------------------------------------------
// cancelSubscriptionForAccountDeletion
// -----------------------------------------------------------------------------

test('cancelSubscriptionForAccountDeletion returns false when no Stripe ID exists', async () => {
  localSubscription = makeLocalSubscription({ stripeSubscriptionId: null });

  const result = await stripeService.cancelSubscriptionForAccountDeletion('user-123');

  assert.deepEqual(result, {
    cancelled: false,
    stripeSubscriptionId: null
  });

  assert.equal(calls.subscriptionsCancel.length, 0);
});

test('cancelSubscriptionForAccountDeletion cancels an existing Stripe subscription', async () => {
  const result = await stripeService.cancelSubscriptionForAccountDeletion('user-123');

  assert.deepEqual(result, {
    cancelled: true,
    stripeSubscriptionId: 'sub_stripe_123'
  });

  assert.deepEqual(calls.subscriptionsCancel, ['sub_stripe_123']);
});

test('cancelSubscriptionForAccountDeletion does not cancel an already canceled Stripe subscription', async () => {
  stripeSubscription = { id: 'sub_stripe_123', status: 'canceled' };

  const result = await stripeService.cancelSubscriptionForAccountDeletion('user-123');

  assert.equal(result.cancelled, false);
  assert.equal(calls.subscriptionsCancel.length, 0);
});

test('cancelSubscriptionForAccountDeletion treats a missing Stripe subscription as already gone', async () => {
  stripeMock.subscriptions.retrieve = async () => {
    throw makeStripeError('No such subscription', 'resource_missing');
  };

  const result = await stripeService.cancelSubscriptionForAccountDeletion('user-123');

  assert.equal(result.cancelled, false);
  assert.equal(result.stripeSubscriptionId, 'sub_stripe_123');
});

test('cancelSubscriptionForAccountDeletion propagates other Stripe errors', async () => {
  stripeMock.subscriptions.retrieve = async () => {
    throw new Error('Stripe unavailable');
  };

  await assert.rejects(
    stripeService.cancelSubscriptionForAccountDeletion('user-123'),
    /Stripe unavailable/
  );
});

// -----------------------------------------------------------------------------
// upgradeSubscription
// -----------------------------------------------------------------------------

test('upgradeSubscription rejects an unknown plan', async () => {
  await assert.rejects(
    stripeService.upgradeSubscription('user-123', 'UnknownPlan'),
    /Failed to upgrade subscription: Invalid plan type/
  );
});

test('upgradeSubscription rejects when no local subscription exists', async () => {
  localSubscription = null;

  await assert.rejects(
    stripeService.upgradeSubscription('user-123', 'Government'),
    /Failed to upgrade subscription: No subscription found/
  );
});

test('upgradeSubscription requires an active local subscription', async () => {
  localSubscription = makeLocalSubscription({ status: 'pending' });

  await assert.rejects(
    stripeService.upgradeSubscription('user-123', 'Government'),
    /Subscription must be active to upgrade/
  );
});

test('upgradeSubscription rejects a past-due subscription', async () => {
  localSubscription = makeLocalSubscription({ status: 'past_due' });

  await assert.rejects(
    stripeService.upgradeSubscription('user-123', 'Government'),
    /Subscription must be active to upgrade/
  );
});

test('upgradeSubscription rejects the same plan and billing frequency', async () => {
  await assert.rejects(
    stripeService.upgradeSubscription('user-123', 'Farmers', 'monthly'),
    /already on the Farmers Monthly plan/
  );
});

test('upgradeSubscription rejects switching directly to Free', async () => {
  await assert.rejects(
    stripeService.upgradeSubscription('user-123', 'Free'),
    /Cannot switch to the Free plan directly/
  );
});

test('upgradeSubscription rejects an invalid billing frequency', async () => {
  await assert.rejects(
    stripeService.upgradeSubscription('user-123', 'Government', 'weekly'),
    /Failed to upgrade subscription: Invalid billing frequency/
  );
});

test('upgradeSubscription starts a new payment when there is no Stripe subscription ID', async () => {
  localSubscription = makeLocalSubscription({ stripeSubscriptionId: null });
  stripeSubscription = makeStripePlan('Government', 'monthly', 999, {
    status: 'incomplete',
    latestInvoice: makePaymentInvoice()
  });
  priceList = [];

  const result = await stripeService.upgradeSubscription('user-123', 'Government');

  assert.equal(result.status, 'pending_payment');
  assert.equal(result.currentPlanType, 'Farmers');
  assert.equal(result.pendingPlanType, 'Government');
  assert.equal(result.clientSecret, 'pi_test_123_secret_test_secret');
  assert.equal(calls.customersCreate.length, 0);
  assert.equal(calls.subscriptionsCreate.length, 1);
});

test('upgradeSubscription creates a Stripe customer when starting payment without one', async () => {
  localSubscription = makeLocalSubscription({
    stripeCustomerId: null,
    stripeSubscriptionId: null
  });
  priceList = [];

  await stripeService.upgradeSubscription('user-123', 'Government');

  assert.equal(calls.customersCreate.length, 1);
  assert.equal(calls.customersCreate[0].email, 'user@example.com');
});

test('upgradeSubscription rejects when the user email is unavailable', async () => {
  localSubscription = makeLocalSubscription({ stripeSubscriptionId: null });
  userRecord = null;

  await assert.rejects(
    stripeService.upgradeSubscription('user-123', 'Government'),
    /User or user email not found/
  );
});

test('upgradeSubscription clears a Stripe ID when the remote subscription is missing', async () => {
  localSubscription = makeLocalSubscription();
  stripeSubscription = makeStripePlan('Government', 'monthly', 999, {
    status: 'incomplete',
    latestInvoice: makePaymentInvoice()
  });

  stripeMock.subscriptions.retrieve = async () => {
    throw makeStripeError('No such subscription', 'resource_missing');
  };

  const result = await stripeService.upgradeSubscription('user-123', 'Government');

  assert.equal(result.status, 'pending_payment');
  assert.ok(
    calls.subscriptionUpdate.some((call) => call.data.stripeSubscriptionId === null)
  );
  assert.equal(calls.subscriptionsCreate.length, 1);
});

test('upgradeSubscription clears a canceled remote subscription before starting a new payment', async () => {
  stripeSubscription = { id: 'sub_stripe_123', status: 'canceled' };
  stripeMock.subscriptions.create = async (args) => {
    calls.subscriptionsCreate.push(args);
    return makeStripePlan('Government', 'monthly', 999, {
      status: 'incomplete',
      latestInvoice: makePaymentInvoice()
    });
  };

  const result = await stripeService.upgradeSubscription('user-123', 'Government');

  assert.equal(result.status, 'pending_payment');
  assert.equal(calls.subscriptionsCreate.length, 1);
});

test('upgradeSubscription starts a new payment after an incomplete-expired attempt', async () => {
  stripeSubscription = { id: 'sub_stripe_123', status: 'incomplete_expired' };
  stripeMock.subscriptions.create = async (args) => {
    calls.subscriptionsCreate.push(args);
    return makeStripePlan('Government', 'monthly', 999, {
      status: 'incomplete',
      latestInvoice: makePaymentInvoice()
    });
  };

  const result = await stripeService.upgradeSubscription('user-123', 'Government');

  assert.equal(result.status, 'pending_payment');
  assert.equal(calls.subscriptionsCreate.length, 1);
});

test('upgradeSubscription reuses an existing incomplete attempt for the same plan', async () => {
  stripeSubscription = makeStripePlan('Government', 'monthly', 999, {
    status: 'incomplete',
    latestInvoice: makePaymentInvoice()
  });

  const result = await stripeService.upgradeSubscription('user-123', 'Government');

  assert.equal(result.status, 'pending_payment');
  assert.equal(result.stripeSubscriptionId, 'sub_stripe_123');
  assert.equal(result.pendingPlanType, 'Government');
  assert.equal(calls.subscriptionsCancel.length, 0);
  assert.equal(calls.subscriptionsCreate.length, 0);
});

test('upgradeSubscription cancels an incomplete attempt for a different plan', async () => {
  stripeSubscription = makeStripePlan('Government', 'monthly', 999, {
    status: 'incomplete',
    latestInvoice: makePaymentInvoice()
  });

  const result = await stripeService.upgradeSubscription('user-123', 'NGOs');

  assert.equal(result.status, 'pending_payment');
  assert.equal(calls.subscriptionsCancel.length, 1);
  assert.equal(calls.subscriptionsCreate.length, 1);
});

test('upgradeSubscription updates an existing live Stripe subscription', async () => {
  stripeSubscription = makeStripePlan('Farmers', 'monthly', 299);

  const result = await stripeService.upgradeSubscription('user-123', 'Government');

  assert.equal(result.status, 'updated');
  assert.equal(updatedSubscription.planType, 'Government');
  assert.equal(updatedSubscription.price, 9.99);
  assert.equal(calls.subscriptionsUpdate.length, 1);
  assert.equal(calls.subscriptionsUpdate[0].args.payment_behavior, 'pending_if_incomplete');
  assert.equal(calls.subscriptionsUpdate[0].args.proration_behavior, 'always_invoice');
});

test('upgradeSubscription retains usage counters during a paid plan change', async () => {
  localSubscription = makeLocalSubscription({
    queriesUsedThisMonth: 17,
    usageCreditsUsedThisMonth: 12
  });

  await stripeService.upgradeSubscription('user-123', 'Government');

  assert.equal(updatedSubscription.queriesUsedThisMonth, 17);
  assert.equal(updatedSubscription.usageCreditsUsedThisMonth, 12);
});

test('upgradeSubscription returns pending payment details for a pending Stripe update', async () => {
  stripeSubscription = makeStripePlan('Government', 'monthly', 999, {
    pendingUpdate: { expires_at: 1800000000 },
    latestInvoice: makePaymentInvoice()
  });

  const result = await stripeService.upgradeSubscription('user-123', 'Government');

  assert.equal(result.status, 'pending_payment');
  assert.equal(result.pendingPlanType, 'Government');
  assert.equal(result.clientSecret, 'pi_test_123_secret_test_secret');
  assert.equal(calls.subscriptionUpdate.length, 0);
});

test('upgradeSubscription notifies the user after a completed plan change', async () => {
  await stripeService.upgradeSubscription('user-123', 'Government');

  assert.equal(calls.emails.length, 1);
  assert.equal(calls.emails[0].type, 'changed');
  assert.equal(calls.emails[0].payload.toEmail, 'user@example.com');
  assert.equal(calls.emails[0].payload.planType, 'Government');
});

test('upgradeSubscription does not send a notification when the user has no email', async () => {
  userRecord = null;

  // The existing paid-subscription update does not require a user lookup until notification.
  const result = await stripeService.upgradeSubscription('user-123', 'Government');

  assert.equal(result.status, 'updated');
  assert.equal(calls.emails.length, 0);
});

test('upgradeSubscription wraps Stripe update failures', async () => {
  subscriptionUpdateError = new Error('price update rejected');

  await assert.rejects(
    stripeService.upgradeSubscription('user-123', 'Government'),
    /Failed to upgrade subscription: price update rejected/
  );
});

// -----------------------------------------------------------------------------
// handleWebhookEvent: dispatch and unknown events
// -----------------------------------------------------------------------------

test('handleWebhookEvent acknowledges an unknown event type', async () => {
  setWebhook('customer.unknown', { id: 'obj_123' });

  const result = await stripeService.handleWebhookEvent(webhookEvent);

  assert.deepEqual(result, { received: true });
  assert.equal(calls.subscriptionFindUnique.length, 0);
});

test('handleWebhookEvent rejects malformed events and propagates handler errors', async () => {
  await assert.rejects(
    stripeService.handleWebhookEvent(null)
  );

  assert.ok(consoleErrors.length > 0);
});

// -----------------------------------------------------------------------------
// payment_intent.succeeded webhook
// -----------------------------------------------------------------------------

test('payment_intent.succeeded activates a pending subscription', async () => {
  localSubscription = makeLocalSubscription({ status: 'pending' });

  setWebhook('payment_intent.succeeded', {
    id: 'pi_test_123',
    subscription: 'sub_stripe_123'
  });

  const result = await stripeService.handleWebhookEvent(webhookEvent);

  assert.deepEqual(result, { received: true });
  assert.equal(updatedSubscription.status, 'active');
});

test('payment_intent.succeeded ignores a one-time payment without a subscription', async () => {
  setWebhook('payment_intent.succeeded', {
    id: 'pi_one_time',
    subscription: null,
    invoice: null
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(calls.subscriptionFindUnique.length, 0);
});

test('payment_intent.succeeded resolves the subscription through its invoice', async () => {
  localSubscription = makeLocalSubscription({ status: 'pending' });

  stripeMock.invoices.retrieve = async (id) => {
    calls.invoicesRetrieve.push({ id });
    return { id, subscription: 'sub_stripe_123' };
  };

  setWebhook('payment_intent.succeeded', {
    id: 'pi_test_123',
    subscription: null,
    invoice: 'in_test_123'
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(calls.invoicesRetrieve.length, 1);
  assert.equal(updatedSubscription.status, 'active');
});

test('payment_intent.succeeded does not reactivate an already active paid plan', async () => {
  localSubscription = makeLocalSubscription({ status: 'active' });

  setWebhook('payment_intent.succeeded', {
    id: 'pi_test_123',
    subscription: 'sub_stripe_123'
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(calls.subscriptionUpdate.length, 0);
});

// -----------------------------------------------------------------------------
// invoice webhooks
// -----------------------------------------------------------------------------

test('invoice.payment_succeeded activates a pending subscription', async () => {
  localSubscription = makeLocalSubscription({ status: 'pending' });

  setWebhook('invoice.payment_succeeded', {
    id: 'in_test_123',
    subscription: 'sub_stripe_123'
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(updatedSubscription.status, 'active');
});

test('invoice.payment_succeeded updates renewal date for an existing active subscription', async () => {
  setWebhook('invoice.payment_succeeded', {
    id: 'in_test_123',
    subscription: 'sub_stripe_123'
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(calls.subscriptionsRetrieve.length, 1);
  assert.equal(updatedSubscription.status, 'active');
  assert.ok(updatedSubscription.renewalDate instanceof Date);
});

test('invoice.paid activates a pending subscription', async () => {
  localSubscription = makeLocalSubscription({ status: 'pending' });

  setWebhook('invoice.paid', {
    id: 'in_test_123',
    subscription: 'sub_stripe_123'
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(updatedSubscription.status, 'active');
});

test('invoice.payment_failed leaves an initial pending subscription pending', async () => {
  localSubscription = makeLocalSubscription({ status: 'pending' });

  setWebhook('invoice.payment_failed', {
    id: 'in_test_123',
    subscription: 'sub_stripe_123'
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(calls.subscriptionUpdate.length, 0);
});

test('invoice.payment_failed leaves a Free plan active during a failed upgrade', async () => {
  localSubscription = makeLocalSubscription({
    planType: 'Free',
    price: 0,
    status: 'active'
  });

  setWebhook('invoice.payment_failed', {
    id: 'in_test_123',
    subscription: 'sub_stripe_123'
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(calls.subscriptionUpdate.length, 0);
});

test('invoice.payment_failed leaves an active subscription unchanged for failed upgrade proration', async () => {
  setWebhook('invoice.payment_failed', {
    id: 'in_test_123',
    subscription: 'sub_stripe_123',
    billing_reason: 'subscription_update'
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(calls.subscriptionUpdate.length, 0);
});

test('invoice.payment_failed marks a paid subscription past_due for a failed renewal', async () => {
  setWebhook('invoice.payment_failed', {
    id: 'in_test_123',
    subscription: 'sub_stripe_123',
    billing_reason: 'subscription_cycle'
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(updatedSubscription.status, 'past_due');
});

// -----------------------------------------------------------------------------
// customer.subscription.updated webhook
// -----------------------------------------------------------------------------

test('customer.subscription.updated clears an incomplete-expired Stripe ID', async () => {
  setWebhook('customer.subscription.updated', {
    id: 'sub_stripe_123',
    status: 'incomplete_expired'
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(updatedSubscription.stripeSubscriptionId, null);
});

test('customer.subscription.updated activates a pending subscription', async () => {
  localSubscription = makeLocalSubscription({ status: 'pending' });

  setWebhook('customer.subscription.updated', {
    ...makeStripePlan('Farmers', 'monthly', 299),
    status: 'active'
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(updatedSubscription.status, 'active');
});

test('customer.subscription.updated ignores a Free account when the Stripe subscription is not active', async () => {
  localSubscription = makeLocalSubscription({
    planType: 'Free',
    price: 0
  });

  setWebhook('customer.subscription.updated', {
    ...makeStripePlan('Government', 'monthly', 999),
    status: 'incomplete'
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(calls.subscriptionUpdate.length, 0);
});

test('customer.subscription.updated activates a Free account when Stripe reports a paid plan', async () => {
  localSubscription = makeLocalSubscription({
    planType: 'Free',
    price: 0
  });

  setWebhook('customer.subscription.updated', {
    ...makeStripePlan('Government', 'monthly', 999),
    status: 'active'
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(updatedSubscription.planType, 'Government');
  assert.equal(updatedSubscription.status, 'active');
});

test('customer.subscription.updated records a scheduled cancellation', async () => {
  setWebhook('customer.subscription.updated', {
    ...makeStripePlan('Farmers', 'monthly', 299, {
      cancelAtPeriodEnd: true
    }),
    status: 'active',
    cancel_at_period_end: true
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(updatedSubscription.status, 'active');
  assert.ok(updatedSubscription.expiryDate instanceof Date);
});

test('customer.subscription.updated applies a changed Stripe plan', async () => {
  setWebhook('customer.subscription.updated', {
    ...makeStripePlan('Government', 'monthly', 999),
    status: 'active'
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(updatedSubscription.planType, 'Government');
  assert.equal(updatedSubscription.price, 9.99);
  assert.equal(updatedSubscription.queriesPerMonth, 200);
});

test('customer.subscription.updated does not reactivate a past-due subscription during a plan change', async () => {
  localSubscription = makeLocalSubscription({ status: 'past_due' });

  setWebhook('customer.subscription.updated', {
    ...makeStripePlan('Government', 'monthly', 999),
    status: 'past_due'
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(updatedSubscription.status, 'past_due');
  assert.equal(updatedSubscription.planType, 'Government');
});

// -----------------------------------------------------------------------------
// customer.subscription.deleted webhook
// -----------------------------------------------------------------------------

test('customer.subscription.deleted reverts a paid subscription to Free', async () => {
  setWebhook('customer.subscription.deleted', {
    id: 'sub_stripe_123',
    ended_at: 1800000000
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(updatedSubscription.planType, 'Free');
  assert.equal(updatedSubscription.status, 'active');
  assert.equal(updatedSubscription.stripeSubscriptionId, null);
  assert.equal(updatedSubscription.stripeCustomerId, 'cus_test_123');
  assert.equal(calls.emails.length, 1);
  assert.equal(calls.emails[0].type, 'ended');
});

test('customer.subscription.deleted clears an abandoned Free-plan upgrade without resetting usage', async () => {
  localSubscription = makeLocalSubscription({
    planType: 'Free',
    price: 0,
    queriesUsedThisMonth: 4,
    usageCreditsUsedThisMonth: 3
  });

  setWebhook('customer.subscription.deleted', {
    id: 'sub_stripe_123',
    ended_at: 1800000000
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(updatedSubscription.stripeSubscriptionId, null);
  assert.equal(updatedSubscription.queriesUsedThisMonth, 4);
  assert.equal(updatedSubscription.usageCreditsUsedThisMonth, 3);
  assert.equal(calls.emails.length, 0);
});

// -----------------------------------------------------------------------------
// payment_method.attached webhook
// -----------------------------------------------------------------------------

test('payment_method.attached sends a notification when the user has an email', async () => {
  setWebhook('payment_method.attached', {
    id: 'pm_test_123',
    customer: 'cus_test_123',
    card: {
      brand: 'visa',
      last4: '4242'
    }
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(calls.emails.length, 1);
  assert.equal(calls.emails[0].type, 'payment-method');
  assert.equal(calls.emails[0].payload.cardBrand, 'visa');
  assert.equal(calls.emails[0].payload.last4, '4242');
});

test('payment_method.attached accepts an expanded customer object', async () => {
  setWebhook('payment_method.attached', {
    id: 'pm_test_123',
    customer: { id: 'cus_test_123' },
    card: { brand: 'mastercard', last4: '4444' }
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(calls.emails.length, 1);
  assert.equal(calls.emails[0].payload.cardBrand, 'mastercard');
});

test('payment_method.attached ignores a payment method without a customer', async () => {
  setWebhook('payment_method.attached', {
    id: 'pm_test_123',
    customer: null
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(calls.subscriptionFindUnique.length, 0);
  assert.equal(calls.emails.length, 0);
});

test('payment_method.attached does not send an email when the user has no email', async () => {
  userRecord = { id: 'user-123', email: null, name: 'Test User' };

  setWebhook('payment_method.attached', {
    id: 'pm_test_123',
    customer: 'cus_test_123',
    card: { brand: 'visa', last4: '4242' }
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(calls.emails.length, 0);
});

// -----------------------------------------------------------------------------
// verifyWebhookSignature
// -----------------------------------------------------------------------------

test('verifyWebhookSignature passes the raw body, signature, and secret to Stripe', () => {
  const body = Buffer.from('{"type":"test"}');
  const signature = 'stripe-signature-test';

  const result = stripeService.verifyWebhookSignature(body, signature);

  assert.equal(result.id, 'evt_test_123');
  assert.deepEqual(calls.webhookConstructEvent[0], {
    body,
    signature,
    secret: 'whsec_test_mock_key'
  });
});

test('verifyWebhookSignature sanitizes Stripe signature errors', () => {
  signatureError = new Error('Detailed Stripe verification failure');

  assert.throws(
    () => stripeService.verifyWebhookSignature('{}', 'invalid-signature'),
    {
      message: 'Webhook signature verification failed'
    }
  );

  assert.ok(consoleErrors.length > 0);
});

// -----------------------------------------------------------------------------
// Additional invoice resolution and webhook edge cases
// -----------------------------------------------------------------------------

test('payment_intent.succeeded resolves an invoice from payment_details.order_reference', async () => {
  localSubscription = makeLocalSubscription({ status: 'pending' });

  stripeMock.invoices.retrieve = async (id) => {
    calls.invoicesRetrieve.push({ id });
    return {
      id,
      parent: {
        subscription_details: {
          subscription: { id: 'sub_stripe_123' }
        }
      }
    };
  };

  setWebhook('payment_intent.succeeded', {
    id: 'pi_test_123',
    subscription: null,
    invoice: null,
    payment_details: {
      order_reference: 'in_order_reference_123'
    }
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.deepEqual(calls.invoicesRetrieve, [
    { id: 'in_order_reference_123' }
  ]);
  assert.equal(updatedSubscription.status, 'active');
});

test('invoice.payment_succeeded resolves a subscription from parent.subscription_details', async () => {
  setWebhook('invoice.payment_succeeded', {
    id: 'in_test_123',
    parent: {
      subscription_details: {
        subscription: 'sub_stripe_123'
      }
    }
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(calls.subscriptionFindUnique.length, 1);
  assert.equal(
    calls.subscriptionFindUnique[0].where.stripeSubscriptionId,
    'sub_stripe_123'
  );
  assert.equal(updatedSubscription.status, 'active');
});

test('invoice.paid resolves a subscription from a subscription item line', async () => {
  localSubscription = makeLocalSubscription({ status: 'pending' });

  setWebhook('invoice.paid', {
    id: 'in_test_123',
    lines: {
      data: [
        { id: 'il_without_subscription' },
        {
          id: 'il_with_subscription',
          parent: {
            subscription_item_details: {
              subscription: { id: 'sub_stripe_123' }
            }
          }
        }
      ]
    }
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(calls.subscriptionFindUnique.length, 1);
  assert.equal(updatedSubscription.status, 'active');
});

test('invoice.payment_failed resolves a subscription from a subscription item line', async () => {
  setWebhook('invoice.payment_failed', {
    id: 'in_test_123',
    billing_reason: 'subscription_cycle',
    lines: {
      data: [{
        parent: {
          subscription_item_details: {
            subscription: 'sub_stripe_123'
          }
        }
      }]
    }
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(updatedSubscription.status, 'past_due');
});

test('webhook handlers safely ignore events without a matching local subscription', async () => {
  localSubscription = null;

  const events = [
    ['payment_intent.succeeded', {
      id: 'pi_test_123',
      subscription: 'sub_missing'
    }],
    ['invoice.payment_succeeded', {
      id: 'in_test_123',
      subscription: 'sub_missing'
    }],
    ['invoice.paid', {
      id: 'in_test_123',
      subscription: 'sub_missing'
    }],
    ['invoice.payment_failed', {
      id: 'in_test_123',
      subscription: 'sub_missing'
    }],
    ['customer.subscription.updated', {
      id: 'sub_missing',
      status: 'active'
    }],
    ['customer.subscription.deleted', {
      id: 'sub_missing'
    }],
    ['payment_method.attached', {
      id: 'pm_test_123',
      customer: 'cus_missing'
    }]
  ];

  for (const [type, object] of events) {
    setWebhook(type, object);
    await stripeService.handleWebhookEvent(webhookEvent);
  }

  assert.equal(calls.subscriptionFindUnique.length, events.length);
  assert.equal(calls.subscriptionUpdate.length, 0);
  assert.equal(calls.emails.length, 0);
});

test('webhook handlers safely ignore events without the required Stripe identifiers', async () => {
  const events = [
    ['payment_intent.succeeded', {
      id: 'pi_one_time',
      subscription: null,
      invoice: null
    }],
    ['invoice.payment_succeeded', { id: 'in_test_123' }],
    ['invoice.paid', { id: 'in_test_123' }],
    ['invoice.payment_failed', { id: 'in_test_123' }],
    ['customer.subscription.updated', { status: 'active' }],
    ['customer.subscription.deleted', {}],
    ['payment_method.attached', {
      id: 'pm_test_123',
      customer: null
    }]
  ];

  for (const [type, object] of events) {
    setWebhook(type, object);
    await stripeService.handleWebhookEvent(webhookEvent);
  }

  assert.equal(calls.subscriptionFindUnique.length, 0);
  assert.equal(calls.subscriptionUpdate.length, 0);
  assert.equal(calls.invoicesRetrieve.length, 0);
  assert.equal(calls.emails.length, 0);
});

test('customer.subscription.updated derives quarterly billing from Stripe recurring price', async () => {
  const stripePlan = makeStripePlan('Government', 'monthly', 999);
  stripePlan.items.data[0].price.metadata = {};
  stripePlan.items.data[0].price.recurring = {
    interval: 'month',
    interval_count: 3
  };

  setWebhook('customer.subscription.updated', {
    ...stripePlan,
    status: 'active'
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(updatedSubscription.planType, 'Government');
  assert.equal(updatedSubscription.billingFrequency, 'quarterly');
});

test('customer.subscription.updated derives yearly billing from Stripe recurring price', async () => {
  const stripePlan = makeStripePlan('Government', 'monthly', 999);
  stripePlan.items.data[0].price.metadata = {};
  stripePlan.items.data[0].price.recurring = {
    interval: 'year',
    interval_count: 1
  };

  setWebhook('customer.subscription.updated', {
    ...stripePlan,
    status: 'active'
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(updatedSubscription.planType, 'Government');
  assert.equal(updatedSubscription.billingFrequency, 'yearly');
});

test('customer.subscription.updated uses the default billing frequency for an unsupported recurring interval', async () => {
  const stripePlan = makeStripePlan('Government', 'monthly', 999);
  stripePlan.items.data[0].price.metadata = {};
  stripePlan.items.data[0].price.recurring = {
    interval: 'week',
    interval_count: 1
  };

  setWebhook('customer.subscription.updated', {
    ...stripePlan,
    status: 'active'
  });

  await stripeService.handleWebhookEvent(webhookEvent);

  assert.equal(updatedSubscription.planType, 'Government');
  assert.equal(updatedSubscription.billingFrequency, 'monthly');
});


// -----------------------------------------------------------------------------
// Additional upgrade validation and Stripe plan-resolution edge cases
// -----------------------------------------------------------------------------

test('upgradeSubscription rejects switching from Free to Free', async () => {
  localSubscription = makeLocalSubscription({
    planType: 'Free',
    price: 0,
    stripeSubscriptionId: null
  });

  await assert.rejects(
    stripeService.upgradeSubscription('user-123', 'Free'),
    /You are already on the Free Monthly plan/
  );

  assert.equal(calls.subscriptionsCreate.length, 0);
  assert.equal(calls.subscriptionUpdate.length, 0);
});

test('upgradeSubscription rejects a new payment attempt without Stripe payment details', async () => {
  localSubscription = makeLocalSubscription({ stripeSubscriptionId: null });
  stripeSubscription = makeStripePlan('Government', 'monthly', 999, {
    status: 'incomplete',
    latestInvoice: {
      id: 'in_upgrade_empty',
      amount_due: 999,
      payment_intent: null
    }
  });
  invoice = {
    id: 'in_upgrade_empty',
    amount_due: 999,
    payment_intent: null
  };

  const originalSetTimeout = global.setTimeout;
  global.setTimeout = (callback) => originalSetTimeout(callback, 0);

  try {
    await assert.rejects(
      stripeService.upgradeSubscription('user-123', 'Government'),
      /Stripe did not create invoice payment details/
    );
  } finally {
    global.setTimeout = originalSetTimeout;
  }
});

test('upgradeSubscription rejects a reused incomplete attempt without payment details', async () => {
  stripeSubscription = makeStripePlan('Government', 'monthly', 999, {
    status: 'incomplete',
    latestInvoice: {
      id: 'in_reused_empty',
      amount_due: 999,
      payment_intent: null
    }
  });
  invoice = {
    id: 'in_reused_empty',
    amount_due: 999,
    payment_intent: null
  };

  const originalSetTimeout = global.setTimeout;
  global.setTimeout = (callback) => originalSetTimeout(callback, 0);

  try {
    await assert.rejects(
      stripeService.upgradeSubscription('user-123', 'Government'),
      /Failed to upgrade subscription: Stripe did not create invoice payment details/
    );
  } finally {
    global.setTimeout = originalSetTimeout;
  }

  assert.equal(calls.subscriptionsCreate.length, 0);
  assert.equal(calls.subscriptionsCancel.length, 0);
});

test('confirmPayment rejects a Stripe subscription without a price or plan', async () => {
  localSubscription = makeLocalSubscription({
    status: 'pending',
    stripeSubscriptionId: 'sub_stripe_123'
  });
  stripeSubscription = {
    id: 'sub_stripe_123',
    status: 'active',
    items: { data: [{ price: null }] }
  };

  await assert.rejects(
    stripeService.confirmPayment('user-123', 'pi_test_123'),
    /Unable to determine subscription plan from Stripe/
  );

  assert.equal(calls.subscriptionUpdate.length, 0);
});

test('confirmPayment resolves a Stripe price ID and product ID', async () => {
  localSubscription = makeLocalSubscription({
    status: 'pending',
    stripeSubscriptionId: 'sub_stripe_123'
  });
  stripeSubscription = {
    id: 'sub_stripe_123',
    status: 'active',
    current_period_end: 1800000000,
    items: {
      data: [{ price: 'price_government_monthly' }]
    }
  };

  stripeMock.prices.retrieve = async (priceId) => {
    assert.equal(priceId, 'price_government_monthly');
    return {
      id: priceId,
      unit_amount: 999,
      currency: 'usd',
      recurring: { interval: 'month', interval_count: 1 },
      product: 'prod_government'
    };
  };

  stripeMock.products.retrieve = async (productId) => {
    assert.equal(productId, 'prod_government');
    return {
      id: productId,
      metadata: { planType: 'Government' }
    };
  };

  const result = await stripeService.confirmPayment('user-123', 'pi_test_123');

  assert.equal(updatedSubscription.planType, 'Government');
  assert.equal(updatedSubscription.price, 9.99);
  assert.equal(updatedSubscription.status, 'active');
  assert.ok(result);
});
