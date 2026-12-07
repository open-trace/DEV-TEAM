const { testRouteModule } = require('./routeTestUtils');

const guestAccessLimiter = function guestAccessLimiter() {};
const startGuestSession = function startGuestSession() {};

testRouteModule({
  title: 'auth routes register the expected endpoints and middleware',
  routePath: '../../../src/routes/authRoutes',
  controllerRequest: '../controllers/authController',
  controllerNames: [
    'signup',
    'login',
    'googleSignIn',
    'logout',
    'verifyEmailAddress',
    'verifyEmailChange',
    'resendVerification',
    'forgotPassword',
    'resetPassword',
  ],
  additionalMocks: {
    'express-rate-limit': () => guestAccessLimiter,
    '../controllers/guestController': { startGuestSession },
  },
  routes: [
    {
      method: 'post',
      path: '/test-access',
      handlers: [guestAccessLimiter, startGuestSession],
    },
    { method: 'post', path: '/signup', controller: 'signup' },
    { method: 'post', path: '/login', controller: 'login' },
    { method: 'post', path: '/google', controller: 'googleSignIn' },
    { method: 'get', path: '/verify-email', controller: 'verifyEmailAddress' },
    { method: 'get', path: '/verify-email-change', controller: 'verifyEmailChange' },
    { method: 'post', path: '/verify-email-change', controller: 'verifyEmailChange' },
    { method: 'post', path: '/resend-verification', controller: 'resendVerification' },
    { method: 'post', path: '/logout', controller: 'logout', protected: true },
    { method: 'post', path: '/forgot-password', controller: 'forgotPassword' },
    { method: 'post', path: '/reset-password', controller: 'resetPassword' },
  ],
});
