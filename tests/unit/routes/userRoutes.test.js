const { testRouteModule } = require('./routeTestUtils');

testRouteModule({
  title: 'user routes register the expected endpoints and middleware',
  routePath: '../../../src/routes/userRoutes',
  controllerRequest: '../controllers/userController',
  controllerNames: [
    'getProfile',
    'updateProfile',
    'deleteAccount',
    'setCountry',
    'completeOnboarding',
    'getSettings',
    'updateSettings',
  ],
  routes: [
    { method: 'get', path: '/me', controller: 'getProfile', protected: true },
    { method: 'put', path: '/me', controller: 'updateProfile', protected: true },
    { method: 'delete', path: '/me', controller: 'deleteAccount', protected: true },
    { method: 'patch', path: '/country', controller: 'setCountry', protected: true },
    { method: 'post', path: '/onboarding', controller: 'completeOnboarding', protected: true },
    { method: 'get', path: '/settings', controller: 'getSettings', protected: true },
    { method: 'put', path: '/settings', controller: 'updateSettings', protected: true },
  ],
});
