const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

function testRouteModule({
  title,
  routePath,
  controllerRequest,
  controllerNames,
  routes,
  additionalMocks = {},
}) {
  test(title, () => {
    const resolvedRoutePath = require.resolve(routePath);
    const registeredRoutes = [];

    const router = {};

    for (const method of [
      'get',
      'post',
      'put',
      'patch',
      'delete',
    ]) {
      router[method] = (path, ...handlers) => {
        registeredRoutes.push({
          method,
          path,
          handlers,
        });

        return router;
      };
    }

    const auth = function authMiddleware() {};

    const controllers = Object.fromEntries(
      controllerNames.map((name) => [
        name,
        function controllerHandler() {},
      ]),
    );

    const originalLoad = Module._load;

    Module._load = function (request, parent, isMain) {
      if (parent?.filename === resolvedRoutePath) {
        if (request === 'express') {
          return { Router: () => router };
        }

        if (request === controllerRequest) {
          return controllers;
        }

        if (Object.prototype.hasOwnProperty.call(additionalMocks, request)) {
          return additionalMocks[request];
        }

        if (request === '../middleware/authMiddleware') {
          return auth;
        }
      }

      return originalLoad.call(this, request, parent, isMain);
    };

    let exportedRouter;

    try {
      delete require.cache[resolvedRoutePath];
      exportedRouter = require(resolvedRoutePath);
    } finally {
      Module._load = originalLoad;
      delete require.cache[resolvedRoutePath];
    }

    assert.equal(exportedRouter, router);

    assert.equal(
      registeredRoutes.length,
      routes.length,
      'Unexpected number of registered routes',
    );

    routes.forEach((expected, index) => {
      const actual = registeredRoutes[index];

      assert.equal(
        actual.method,
        expected.method,
        `Incorrect HTTP method for route ${index + 1}`,
      );

      assert.equal(
        actual.path,
        expected.path,
        `Incorrect path for route ${index + 1}`,
      );

      const expectedHandlers = expected.handlers || (
        expected.protected
          ? [auth, controllers[expected.controller]]
          : [controllers[expected.controller]]
      );

      assert.deepEqual(
        actual.handlers,
        expectedHandlers,
        `Incorrect handlers or authentication configuration for ${expected.method.toUpperCase()} ${expected.path}`,
      );
    });
  });
}

module.exports = { testRouteModule };
