const { testRouteModule } = require('./routeTestUtils');

testRouteModule({
  title: 'payment routes register the expected endpoints and middleware',
  routePath: '../../../src/routes/paymentRoutes',
  controllerRequest: '../controllers/paymentController',
  controllerNames: [
    'createPaymentIntent',
    'confirmPayment',
    'cancelSubscription',
    'upgradeSubscription',
    'handleStripeWebhook',
  ],
  routes: [
    { method: 'post', path: '/create-intent', controller: 'createPaymentIntent', protected: true },
    { method: 'post', path: '/confirm', controller: 'confirmPayment', protected: true },
    { method: 'post', path: '/cancel', controller: 'cancelSubscription', protected: true },
    { method: 'post', path: '/upgrade', controller: 'upgradeSubscription', protected: true },
    { method: 'post', path: '/webhooks/stripe', controller: 'handleStripeWebhook' },
  ],
});
