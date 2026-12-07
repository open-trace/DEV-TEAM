const { testRouteModule } = require('./routeTestUtils');

testRouteModule({
  title: 'prompt routes register the expected endpoints and middleware',
  routePath: '../../../src/routes/promptRoutes',
  controllerRequest: '../controllers/promptController',
  controllerNames: ['getMyPrompts'],
  routes: [
    { method: 'get', path: '/', controller: 'getMyPrompts', protected: true },
  ],
});
