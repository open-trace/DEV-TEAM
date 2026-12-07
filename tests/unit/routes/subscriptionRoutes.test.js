const { testRouteModule } = require('./routeTestUtils');

testRouteModule({
  title: 'subscription routes register the expected endpoints and middleware',
  routePath: '../../../src/routes/subscriptionRoutes',
  controllerRequest: '../controllers/subscriptionController',
  controllerNames: [
    'getPlans',
    'selectPlan',
    'getCurrentSubscription',
    'isSubscriptionActive',
  ],
  routes: [
    { method: 'get', path: '/plans', controller: 'getPlans' },
    { method: 'post', path: '/select', controller: 'selectPlan', protected: true },
    { method: 'get', path: '/current', controller: 'getCurrentSubscription', protected: true },
    { method: 'get', path: '/is-active', controller: 'isSubscriptionActive', protected: true },
  ],
});
