// Unit tests for the email service.
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const originalLoad = Module._load;
const originalEnv = { ...process.env };

let emailService;
let transporterMock;
let nodemailerMock;
let sentMessages;
let transportOptions;
let testAccountCalls;
let previewUrl;
let sendMailError;
let createTransportError;
let createTestAccountError;
let consoleLogs;
let consoleErrors;
let originalConsoleLog;
let originalConsoleError;

const makeTransporter = () => ({
  sendMail: async (message) => {
    sentMessages.push(message);

    if (sendMailError) {
      throw sendMailError;
    }

    return { messageId: 'test-message-123' };
  }
});

const loadEmailService = () => {
  const servicePath = require.resolve('../../../src/services/emailService');

  delete require.cache[servicePath];

  Module._load = function (request, parent, isMain) {
    if (
      request === 'nodemailer' &&
      parent?.filename === servicePath
    ) {
      return nodemailerMock;
    }

    return originalLoad.call(this, request, parent, isMain);
  };

  try {
    emailService = require(servicePath);
  } finally {
    Module._load = originalLoad;
  }

  return emailService;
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
};

test.beforeEach(() => {
  resetEnvironment();

  sentMessages = [];
  transportOptions = [];
  testAccountCalls = 0;
  previewUrl = 'https://ethereal.email/message/test-preview';
  sendMailError = null;
  createTransportError = null;
  createTestAccountError = null;
  consoleLogs = [];
  consoleErrors = [];

  transporterMock = makeTransporter();

  nodemailerMock = {
    createTransport: (options) => {
      transportOptions.push(options);

      if (createTransportError) {
        throw createTransportError;
      }

      return transporterMock;
    },

    createTestAccount: async () => {
      testAccountCalls += 1;

      if (createTestAccountError) {
        throw createTestAccountError;
      }

      return {
        user: 'ethereal-user',
        pass: 'ethereal-password'
      };
    },

    getTestMessageUrl: () => previewUrl
  };

  originalConsoleLog = console.log;
  originalConsoleError = console.error;

  console.log = (...args) => consoleLogs.push(args);
  console.error = (...args) => consoleErrors.push(args);

  loadEmailService();
});

test.afterEach(() => {
  Module._load = originalLoad;
  console.log = originalConsoleLog;
  console.error = originalConsoleError;
  resetEnvironment();

  const servicePath = require.resolve('../../../src/services/emailService');
  delete require.cache[servicePath];
});

test('email service exports all supported email functions', () => {
  const expectedExports = [
    'sendVerificationEmail',
    'sendPasswordResetEmail',
    'sendPaymentMethodAddedEmail',
    'sendSubscriptionChangedEmail',
    'sendSubscriptionCancelledEmail',
    'sendSubscriptionEndedEmail',
    'sendPasswordChangedEmail',
    'sendEmailChangeVerificationEmail',
    'sendEmailChangeRequestedEmail',
    'sendEmailChangedEmail',
    'sendNewDeviceLoginEmail',
    'sendAccountDeletedEmail'
  ];

  for (const name of expectedExports) {
    assert.equal(typeof emailService[name], 'function');
  }

  assert.equal(Object.keys(emailService).length, expectedExports.length);
});

test('custom SMTP configuration creates a transporter with the supplied settings', async () => {
  process.env.SMTP_HOST = 'smtp.example.com';
  process.env.SMTP_PORT = '465';
  process.env.SMTP_SECURE = 'true';
  process.env.SMTP_USER = 'smtp-user';
  process.env.SMTP_PASS = 'smtp-password';

  loadEmailService();

  await emailService.sendVerificationEmail({
    toEmail: 'user@example.com',
    name: 'Test User',
    verificationToken: 'token-123'
  });

  assert.deepEqual(transportOptions[0], {
    host: 'smtp.example.com',
    port: 465,
    secure: true,
    auth: {
      user: 'smtp-user',
      pass: 'smtp-password'
    }
  });

  assert.equal(testAccountCalls, 0);
});

test('custom SMTP uses secure false unless SMTP_SECURE is exactly true', async () => {
  process.env.SMTP_HOST = 'smtp.example.com';
  process.env.SMTP_PORT = '587';
  process.env.SMTP_SECURE = 'TRUE';
  process.env.SMTP_USER = 'smtp-user';
  process.env.SMTP_PASS = 'smtp-password';

  loadEmailService();

  await emailService.sendVerificationEmail({
    toEmail: 'user@example.com',
    verificationToken: 'token'
  });

  assert.equal(transportOptions[0].secure, false);
});

test('non-production environment falls back to Ethereal when SMTP is not configured', async () => {
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_PORT;
  delete process.env.SMTP_USER;
  delete process.env.SMTP_PASS;
  process.env.NODE_ENV = 'test';

  loadEmailService();

  await emailService.sendVerificationEmail({
    toEmail: 'user@example.com',
    verificationToken: 'token'
  });

  assert.equal(testAccountCalls, 1);
  assert.deepEqual(transportOptions[0], {
    host: 'smtp.ethereal.email',
    port: 587,
    secure: false,
    auth: {
      user: 'ethereal-user',
      pass: 'ethereal-password'
    }
  });
});

test('production without SMTP configuration rejects email delivery', async () => {
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_PORT;
  delete process.env.SMTP_USER;
  delete process.env.SMTP_PASS;
  process.env.NODE_ENV = 'production';

  loadEmailService();

  await assert.rejects(
    emailService.sendVerificationEmail({
      toEmail: 'user@example.com',
      verificationToken: 'token'
    }),
    {
      message: 'SMTP configuration is missing in production environment.'
    }
  );

  assert.equal(testAccountCalls, 0);
  assert.equal(sentMessages.length, 0);
});

test('transporter is reused across multiple emails', async () => {
  process.env.SMTP_HOST = 'smtp.example.com';
  process.env.SMTP_PORT = '587';
  process.env.SMTP_USER = 'smtp-user';
  process.env.SMTP_PASS = 'smtp-password';

  loadEmailService();

  await emailService.sendVerificationEmail({
    toEmail: 'one@example.com',
    verificationToken: 'one'
  });

  await emailService.sendPasswordResetEmail({
    toEmail: 'two@example.com',
    resetToken: 'two'
  });

  assert.equal(transportOptions.length, 1);
  assert.equal(sentMessages.length, 2);
});

test('sendVerificationEmail sends the expected recipient, subject and verification link', async () => {
  process.env.SMTP_HOST = 'smtp.example.com';
  process.env.SMTP_PORT = '587';
  process.env.SMTP_USER = 'smtp-user';
  process.env.SMTP_PASS = 'smtp-password';
  process.env.WEB_BASE_URL = 'https://custom.example.com';

  loadEmailService();

  const result = await emailService.sendVerificationEmail({
    toEmail: 'user@example.com',
    name: 'Test User',
    verificationToken: 'token with spaces'
  });

  assert.equal(sentMessages.length, 1);

  const message = sentMessages[0];

  assert.equal(message.to, 'user@example.com');
  assert.equal(message.from, 'Ask ADZA <no-reply@askadza.com>');
  assert.equal(
    message.subject,
    'Verify your email address for Ask ADZA'
  );
  assert.match(message.html, /Welcome to Ask ADZA/);
  assert.match(
    message.html,
    /https:\/\/custom\.example\.com\/verify-email\?token=token%20with%20spaces/
  );
  assert.match(message.text, /Please verify your email/);
  assert.match(message.text, /Ask ADZA is built by OpenTrace Africa/);
  assert.equal(result.info.messageId, 'test-message-123');
  assert.equal(result.previewUrl, previewUrl);
  assert.deepEqual(consoleLogs[0], ['Email preview URL:', previewUrl]);
});

test('sendVerificationEmail uses the default web URL when WEB_BASE_URL is missing', async () => {
  process.env.SMTP_HOST = 'smtp.example.com';
  process.env.SMTP_PORT = '587';
  process.env.SMTP_USER = 'smtp-user';
  process.env.SMTP_PASS = 'smtp-password';
  delete process.env.WEB_BASE_URL;

  loadEmailService();

  await emailService.sendVerificationEmail({
    toEmail: 'user@example.com',
    verificationToken: 'abc'
  });

  assert.match(
    sentMessages[0].html,
    /https:\/\/askadza\.com\/verify-email\?token=abc/
  );
});

test('sendEmail uses a custom MAIL_FROM value when configured', async () => {
  process.env.SMTP_HOST = 'smtp.example.com';
  process.env.SMTP_PORT = '587';
  process.env.SMTP_USER = 'smtp-user';
  process.env.SMTP_PASS = 'smtp-password';
  process.env.MAIL_FROM = 'Custom Sender <custom@example.com>';

  loadEmailService();

  await emailService.sendVerificationEmail({
    toEmail: 'user@example.com',
    verificationToken: 'abc'
  });

  assert.equal(
    sentMessages[0].from,
    'Custom Sender <custom@example.com>'
  );
});

test('sendEmail omits preview logging when Nodemailer returns no preview URL', async () => {
  process.env.SMTP_HOST = 'smtp.example.com';
  process.env.SMTP_PORT = '587';
  process.env.SMTP_USER = 'smtp-user';
  process.env.SMTP_PASS = 'smtp-password';
  previewUrl = null;

  loadEmailService();

  const result = await emailService.sendVerificationEmail({
    toEmail: 'user@example.com',
    verificationToken: 'abc'
  });

  assert.equal(result.previewUrl, null);
  assert.equal(consoleLogs.length, 0);
});

test('sendVerificationEmail propagates SMTP delivery errors', async () => {
  process.env.SMTP_HOST = 'smtp.example.com';
  process.env.SMTP_PORT = '587';
  process.env.SMTP_USER = 'smtp-user';
  process.env.SMTP_PASS = 'smtp-password';

  const expectedError = new Error('SMTP delivery failed');
  sendMailError = expectedError;

  loadEmailService();

  await assert.rejects(
    emailService.sendVerificationEmail({
      toEmail: 'user@example.com',
      verificationToken: 'abc'
    }),
    expectedError
  );
});

// Configure a fresh service instance with mocked custom SMTP.
const configureSmtp = (extraEnvironment = {}) => {
  Object.assign(process.env, {
    SMTP_HOST: 'smtp.example.com',
    SMTP_PORT: '587',
    SMTP_USER: 'smtp-user',
    SMTP_PASS: 'smtp-password',
    ...extraEnvironment
  });

  loadEmailService();
};

const assertNotificationMessage = (result, expectedSubject, expectedHeading) => {
  assert.equal(result.sent, true);
  assert.equal(result.previewUrl, previewUrl);
  assert.equal(sentMessages.length, 1);
  assert.equal(sentMessages[0].subject, expectedSubject);
  assert.match(sentMessages[0].html, new RegExp(expectedHeading));
  assert.ok(sentMessages[0].text.length > 0);
};

test('sendPasswordResetEmail sends an encoded password reset link', async () => {
  configureSmtp();

  await emailService.sendPasswordResetEmail({
    toEmail: 'user@example.com',
    name: 'Test User',
    resetToken: 'reset token/123'
  });

  const message = sentMessages[0];

  assert.equal(message.to, 'user@example.com');
  assert.equal(message.subject, 'Reset your Ask ADZA password');
  assert.match(message.html, /Password reset request/);
  assert.match(
    message.html,
    /https:\/\/askadza\.com\/reset-password\?token=reset%20token%2F123/
  );
  assert.match(message.text, /This link expires in 1 hour/);
});

test('sendPasswordResetEmail includes the recipient greeting', async () => {
  configureSmtp();

  await emailService.sendPasswordResetEmail({
    toEmail: 'user@example.com',
    name: 'Jane'
  });

  assert.match(sentMessages[0].html, /Hello Jane,/);
  assert.match(sentMessages[0].text, /Hello Jane,/);
});

test('sendPaymentMethodAddedEmail formats a card brand and last four digits', async () => {
  configureSmtp();

  const result = await emailService.sendPaymentMethodAddedEmail({
    toEmail: 'user@example.com',
    name: 'Jane',
    cardBrand: 'visa',
    last4: '4242'
  });

  assertNotificationMessage(
    result,
    'A payment method was added to your Ask ADZA account',
    'New payment method added'
  );

  assert.match(sentMessages[0].html, /Visa card ending in 4242/);
  assert.match(sentMessages[0].text, /Visa card ending in 4242/);
  assert.match(sentMessages[0].html, /https:\/\/askadza\.com\/settings/);
});

test('sendPaymentMethodAddedEmail handles a missing card brand', async () => {
  configureSmtp();

  const result = await emailService.sendPaymentMethodAddedEmail({
    toEmail: 'user@example.com',
    last4: '1234'
  });

  assert.equal(result.sent, true);
  assert.match(sentMessages[0].text, /Card ending in 1234/);
});

test('sendPaymentMethodAddedEmail handles a missing last four digits', async () => {
  configureSmtp();

  const result = await emailService.sendPaymentMethodAddedEmail({
    toEmail: 'user@example.com',
    cardBrand: 'mastercard'
  });

  assert.equal(result.sent, true);
  assert.match(sentMessages[0].text, /A new payment method was added/);
});

test('sendPaymentMethodAddedEmail handles missing card information', async () => {
  configureSmtp();

  const result = await emailService.sendPaymentMethodAddedEmail({
    toEmail: 'user@example.com'
  });

  assert.equal(result.sent, true);
  assert.match(sentMessages[0].text, /A new payment method was added/);
});

test('sendSubscriptionChangedEmail includes plan, price and billing frequency', async () => {
  configureSmtp();

  const result = await emailService.sendSubscriptionChangedEmail({
    toEmail: 'user@example.com',
    name: 'Jane',
    planType: 'Premium',
    price: 19.99,
    billingFrequency: 'yearly',
    renewalDate: '2026-10-16T00:00:00.000Z'
  });

  assertNotificationMessage(
    result,
    'Your Ask ADZA plan is now Premium',
    'Your plan has been updated'
  );

  assert.match(sentMessages[0].text, /Premium plan at \$19\.99 yearly/);
  assert.match(sentMessages[0].text, /Your next payment is due on/);
  assert.match(sentMessages[0].html, /https:\/\/askadza\.com\/settings/);
});

test('sendSubscriptionChangedEmail defaults billing frequency to monthly', async () => {
  configureSmtp();

  const result = await emailService.sendSubscriptionChangedEmail({
    toEmail: 'user@example.com',
    planType: 'Basic',
    price: 10
  });

  assert.equal(result.sent, true);
  assert.match(sentMessages[0].text, /Basic plan at \$10\.00 monthly/);
});

test('sendSubscriptionChangedEmail handles a missing or invalid renewal date', async () => {
  configureSmtp();

  const result = await emailService.sendSubscriptionChangedEmail({
    toEmail: 'user@example.com',
    planType: 'Basic',
    price: 10,
    renewalDate: 'not-a-date'
  });

  assert.equal(result.sent, true);
  assert.match(sentMessages[0].text, /Your plan is active now/);
});

test('sendSubscriptionChangedEmail formats zero and missing prices safely', async () => {
  configureSmtp();

  await emailService.sendSubscriptionChangedEmail({
    toEmail: 'user@example.com',
    planType: 'Free',
    price: 0
  });

  assert.match(sentMessages[0].text, /Free plan at \$0\.00 monthly/);
});

test('sendSubscriptionCancelledEmail includes the subscription end date', async () => {
  configureSmtp();

  const result = await emailService.sendSubscriptionCancelledEmail({
    toEmail: 'user@example.com',
    name: 'Jane',
    planType: 'Premium',
    expiresAt: '2026-10-16T00:00:00.000Z'
  });

  assertNotificationMessage(
    result,
    'Your Ask ADZA subscription has been cancelled',
    'Subscription cancelled'
  );

  assert.match(sentMessages[0].text, /Premium subscription has been cancelled/);
  assert.match(sentMessages[0].text, /You keep access until/);
  assert.match(sentMessages[0].html, /https:\/\/askadza\.com\/settings/);
});

test('sendSubscriptionCancelledEmail handles immediate cancellation', async () => {
  configureSmtp();

  const result = await emailService.sendSubscriptionCancelledEmail({
    toEmail: 'user@example.com',
    planType: 'Premium',
    endsImmediately: true
  });

  assert.equal(result.sent, true);
  assert.match(
    sentMessages[0].text,
    /Your account has returned to the Free plan/
  );
});

test('sendSubscriptionCancelledEmail defaults the plan type to paid', async () => {
  configureSmtp();

  const result = await emailService.sendSubscriptionCancelledEmail({
    toEmail: 'user@example.com'
  });

  assert.equal(result.sent, true);
  assert.match(sentMessages[0].text, /Your paid subscription has been cancelled/);
});

test('sendSubscriptionCancelledEmail handles an invalid expiry date', async () => {
  configureSmtp();

  const result = await emailService.sendSubscriptionCancelledEmail({
    toEmail: 'user@example.com',
    planType: 'Premium',
    expiresAt: 'invalid-date'
  });

  assert.equal(result.sent, true);
  assert.match(
    sentMessages[0].text,
    /You keep access until the end of the current billing period/
  );
});

test('sendSubscriptionEndedEmail sends the Free plan notification', async () => {
  configureSmtp();

  const result = await emailService.sendSubscriptionEndedEmail({
    toEmail: 'user@example.com',
    name: 'Jane'
  });

  assertNotificationMessage(
    result,
    'Your Ask ADZA subscription has ended',
    'Your subscription has ended'
  );

  assert.match(sentMessages[0].text, /account is now on the Free plan/);
  assert.match(sentMessages[0].text, /You can subscribe again/);
  assert.match(sentMessages[0].html, /Choose a plan/);
});

test('sendPasswordChangedEmail sends the password change notification', async () => {
  configureSmtp();

  const result = await emailService.sendPasswordChangedEmail({
    toEmail: 'user@example.com',
    name: 'Jane'
  });

  assertNotificationMessage(
    result,
    'Your Ask ADZA password was changed',
    'Your password was changed'
  );

  assert.match(sentMessages[0].text, /password for your Ask ADZA account was changed/);
  assert.match(sentMessages[0].html, /forgot-password/);
});

test('sendEmailChangeVerificationEmail sends an encoded confirmation link', async () => {
  configureSmtp();

  const result = await emailService.sendEmailChangeVerificationEmail({
    toEmail: 'new@example.com',
    name: 'Jane',
    currentEmail: 'old@example.com',
    changeToken: 'change token/123'
  });

  assert.equal(result.info.messageId, 'test-message-123');
  assert.equal(sentMessages[0].to, 'new@example.com');
  assert.equal(
    sentMessages[0].subject,
    'Confirm your new email address for Ask ADZA'
  );

  assert.match(sentMessages[0].text, /old@example\.com to this one/);
  assert.match(
    sentMessages[0].html,
    /https:\/\/askadza\.com\/verify-email-change\?token=change%20token%2F123/
  );
  assert.match(sentMessages[0].text, /This link expires in 24 hours/);
});

test('sendEmailChangeVerificationEmail propagates delivery errors', async () => {
  configureSmtp();

  const expectedError = new Error('Email confirmation delivery failed');
  sendMailError = expectedError;

  await assert.rejects(
    emailService.sendEmailChangeVerificationEmail({
      toEmail: 'new@example.com',
      currentEmail: 'old@example.com',
      changeToken: 'token'
    }),
    expectedError
  );

  assert.equal(sentMessages.length, 1);
});

test('sendEmailChangeRequestedEmail informs the current address about the request', async () => {
  configureSmtp();

  const result = await emailService.sendEmailChangeRequestedEmail({
    toEmail: 'old@example.com',
    name: 'Jane',
    newEmail: 'new@example.com'
  });

  assertNotificationMessage(
    result,
    'A request to change your Ask ADZA email address',
    'Email address change requested'
  );

  assert.match(sentMessages[0].text, /new@example\.com/);
  assert.match(sentMessages[0].text, /account still uses this address/);
  assert.match(sentMessages[0].html, /forgot-password/);
});

test('sendEmailChangedEmail informs the recipient of the completed email change', async () => {
  configureSmtp();

  const result = await emailService.sendEmailChangedEmail({
    toEmail: 'old@example.com',
    name: 'Jane',
    previousEmail: 'old@example.com',
    newEmail: 'new@example.com'
  });

  assertNotificationMessage(
    result,
    'The email address on your Ask ADZA account was changed',
    'Your email address was changed'
  );

  assert.match(sentMessages[0].text, /changed from old@example\.com to new@example\.com/);
  assert.match(sentMessages[0].text, /Sign in from now on with the new address/);
  assert.match(sentMessages[0].html, /forgot-password/);
});

test('sendNewDeviceLoginEmail includes device, IP address and UTC sign-in time', async () => {
  configureSmtp();

  const result = await emailService.sendNewDeviceLoginEmail({
    toEmail: 'user@example.com',
    name: 'Jane',
    device: 'Chrome on Windows',
    ipAddress: '192.0.2.10',
    signedInAt: '2026-10-16T14:32:00.000Z'
  });

  assertNotificationMessage(
    result,
    'New sign-in to your Ask ADZA account',
    'New sign-in to your account'
  );

  assert.match(sentMessages[0].text, /Device: Chrome on Windows/);
  assert.match(sentMessages[0].text, /IP address: 192\.0\.2\.10/);
  assert.match(sentMessages[0].text, /Time: 16 October 2026 at 14:32 UTC/);
  assert.match(sentMessages[0].html, /forgot-password/);
});

test('sendNewDeviceLoginEmail handles missing optional device details', async () => {
  configureSmtp();

  const result = await emailService.sendNewDeviceLoginEmail({
    toEmail: 'user@example.com'
  });

  assert.equal(result.sent, true);
  assert.doesNotMatch(sentMessages[0].text, /Device:/);
  assert.doesNotMatch(sentMessages[0].text, /IP address:/);
  assert.doesNotMatch(sentMessages[0].text, /Time:/);
});

test('sendNewDeviceLoginEmail handles an invalid sign-in date', async () => {
  configureSmtp();

  const result = await emailService.sendNewDeviceLoginEmail({
    toEmail: 'user@example.com',
    device: 'Firefox on Linux',
    signedInAt: 'invalid-date'
  });

  assert.equal(result.sent, true);
  assert.match(sentMessages[0].text, /Device: Firefox on Linux/);
  assert.doesNotMatch(sentMessages[0].text, /Time:/);
});

test('sendAccountDeletedEmail sends an account deletion notification without a button', async () => {
  configureSmtp();

  const result = await emailService.sendAccountDeletedEmail({
    toEmail: 'user@example.com',
    name: 'Jane'
  });

  assertNotificationMessage(
    result,
    'Your Ask ADZA account has been deleted',
    'Your account has been deleted'
  );

  assert.match(sentMessages[0].text, /chat history/);
  assert.match(sentMessages[0].text, /subscription will not be charged again/);
  assert.doesNotMatch(sentMessages[0].html, /<a\s/);
  assert.doesNotMatch(sentMessages[0].text, /Choose a plan/);
});

test('notification email delivery failures return a safe failure result', async () => {
  configureSmtp();

  const expectedError = new Error('SMTP unavailable');
  sendMailError = expectedError;

  const result = await emailService.sendPasswordChangedEmail({
    toEmail: 'user@example.com'
  });

  assert.deepEqual(result, {
    sent: false,
    previewUrl: null
  });

  assert.equal(consoleErrors.length, 1);
  assert.equal(consoleErrors[0][0], 'Failed to send password changed email:');
  assert.equal(consoleErrors[0][1], expectedError);
});

test('notification email failures are caught when transporter creation fails', async () => {
  configureSmtp();

  const expectedError = new Error('Transport creation failed');
  createTransportError = expectedError;

  const result = await emailService.sendPasswordChangedEmail({
    toEmail: 'user@example.com'
  });

  assert.deepEqual(result, {
    sent: false,
    previewUrl: null
  });

  assert.equal(consoleErrors.length, 1);
  assert.equal(consoleErrors[0][1], expectedError);
});

test('notification email failures are caught when Ethereal account creation fails', async () => {
  process.env.NODE_ENV = 'development';
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_PORT;
  delete process.env.SMTP_USER;
  delete process.env.SMTP_PASS;

  loadEmailService();

  const expectedError = new Error('Ethereal account unavailable');
  createTestAccountError = expectedError;

  const result = await emailService.sendPasswordChangedEmail({
    toEmail: 'user@example.com'
  });

  assert.deepEqual(result, {
    sent: false,
    previewUrl: null
  });

  assert.equal(testAccountCalls, 1);
  assert.equal(consoleErrors.length, 1);
  assert.equal(consoleErrors[0][1], expectedError);
});

test('HTML email content escapes recipient names and dynamic text', async () => {
  configureSmtp();

  await emailService.sendEmailChangeRequestedEmail({
    toEmail: 'user@example.com',
    name: '<script>alert("name")</script>',
    newEmail: '<script>alert("email")</script>'
  });

  const message = sentMessages[0];

  assert.match(message.html, /&lt;script&gt;/);
  assert.match(message.html, /&quot;name&quot;/);
  assert.match(message.html, /&quot;email&quot;/);
  assert.doesNotMatch(message.html, /<script>/);
});

test('HTML email content escapes ampersands and angle brackets in dynamic values', async () => {
  configureSmtp();

  await emailService.sendEmailChangeVerificationEmail({
    toEmail: 'user@example.com',
    currentEmail: 'old&<user@example.com>',
    changeToken: 'token'
  });

  assert.match(sentMessages[0].html, /old&amp;&lt;user@example\.com&gt;/);
  assert.doesNotMatch(sentMessages[0].html, /old&<user/);
});

test('email templates handle missing recipient names with a generic greeting', async () => {
  configureSmtp();

  await emailService.sendPasswordChangedEmail({
    toEmail: 'user@example.com'
  });

  assert.match(sentMessages[0].html, /Hello,/);
  assert.match(sentMessages[0].text, /Hello,/);
  assert.doesNotMatch(sentMessages[0].text, /Hello undefined/);
});

test('notification emails retain their preview URL when delivery succeeds', async () => {
  configureSmtp();

  const result = await emailService.sendSubscriptionEndedEmail({
    toEmail: 'user@example.com'
  });

  assert.equal(result.sent, true);
  assert.equal(result.previewUrl, previewUrl);
});

test('notification emails return a null preview URL when no preview is available', async () => {
  configureSmtp();
  previewUrl = null;

  const result = await emailService.sendAccountDeletedEmail({
    toEmail: 'user@example.com'
  });

  assert.deepEqual(result, {
    sent: true,
    previewUrl: null
  });
});

test('sendPasswordChangedEmail uses the configured custom web base URL', async () => {
  process.env.WEB_BASE_URL = 'https://app.custom.example';
  configureSmtp({
    WEB_BASE_URL: 'https://app.custom.example'
  });

  await emailService.sendPasswordChangedEmail({
    toEmail: 'user@example.com'
  });

  assert.match(
    sentMessages[0].html,
    /https:\/\/app\.custom\.example\/forgot-password/
  );
});

test('all notification email templates include the Ask ADZA organisation footer', async () => {
  configureSmtp();

  const notificationCalls = [
    () => emailService.sendPaymentMethodAddedEmail({ toEmail: 'user@example.com' }),
    () => emailService.sendSubscriptionChangedEmail({ toEmail: 'user@example.com' }),
    () => emailService.sendSubscriptionCancelledEmail({ toEmail: 'user@example.com' }),
    () => emailService.sendSubscriptionEndedEmail({ toEmail: 'user@example.com' }),
    () => emailService.sendPasswordChangedEmail({ toEmail: 'user@example.com' }),
    () => emailService.sendEmailChangeRequestedEmail({ toEmail: 'user@example.com' }),
    () => emailService.sendEmailChangedEmail({ toEmail: 'user@example.com' }),
    () => emailService.sendNewDeviceLoginEmail({ toEmail: 'user@example.com' }),
    () => emailService.sendAccountDeletedEmail({ toEmail: 'user@example.com' })
  ];

  for (const sendNotification of notificationCalls) {
    const result = await sendNotification();

    assert.equal(result.sent, true);
    assert.match(
      sentMessages[sentMessages.length - 1].html,
      /Ask ADZA is built by OpenTrace Africa\./
    );
    assert.match(
      sentMessages[sentMessages.length - 1].text,
      /Ask ADZA is built by OpenTrace Africa\./
    );
  }

  assert.equal(sentMessages.length, notificationCalls.length);
});

test('partially configured SMTP falls back to Ethereal when the password is missing', async () => {
  process.env.NODE_ENV = 'test';
  process.env.SMTP_HOST = 'smtp.example.com';
  process.env.SMTP_PORT = '587';
  process.env.SMTP_USER = 'smtp-user';
  delete process.env.SMTP_PASS;

  loadEmailService();

  await emailService.sendVerificationEmail({
    toEmail: 'user@example.com',
    verificationToken: 'token'
  });

  assert.equal(testAccountCalls, 1);
  assert.deepEqual(transportOptions[0], {
    host: 'smtp.ethereal.email',
    port: 587,
    secure: false,
    auth: {
      user: 'ethereal-user',
      pass: 'ethereal-password'
    }
  });
});

test('sendSubscriptionChangedEmail formats a Date object as the renewal date', async () => {
  configureSmtp();

  const result = await emailService.sendSubscriptionChangedEmail({
    toEmail: 'user@example.com',
    planType: 'Premium',
    price: 19.99,
    renewalDate: new Date('2026-10-16T00:00:00.000Z')
  });

  assert.equal(result.sent, true);
  assert.match(sentMessages[0].text, /Your next payment is due on/);
  assert.match(sentMessages[0].text, /16 October 2026/);
});

test('sendNewDeviceLoginEmail formats a Date object as the sign-in time', async () => {
  configureSmtp();

  const result = await emailService.sendNewDeviceLoginEmail({
    toEmail: 'user@example.com',
    signedInAt: new Date('2026-10-16T14:32:00.000Z')
  });

  assert.equal(result.sent, true);
  assert.match(sentMessages[0].text, /Time: 16 October 2026 at 14:32 UTC/);
});
