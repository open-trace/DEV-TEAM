const express = require('express');
const { signup, login, googleSignIn, logout, verifyEmailAddress, verifyEmailChange, resendVerification, forgotPassword, resetPassword } = require('../controllers/authController');
const auth = require('../middleware/authMiddleware');
const rateLimit = require('express-rate-limit');
const { startGuestSession } = require('../controllers/guestController');

const router = express.Router();

// Each call to the guest link creates a new account, so cap it per network. Clients
// in one office share an IP, hence 20 an hour rather than a handful. Wrong-key
// attempts count too, which also slows down anyone guessing the key.
const guestAccessLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    code: 'GUEST_RATE_LIMITED',
    message: 'Too many guest sessions from this network. Please try again later.'
  }
});

/**
 * @route   POST /api/auth/test-access
 * @desc    Start a guest session from the shared test link (temporary, for testers)
 * @access  Public, needs the key from the link
 */
router.post('/test-access', guestAccessLimiter, startGuestSession);

/**
 * @route   POST /api/auth/signup
 * @desc    Register a new user
 * @access  Public
 */
router.post('/signup', signup);

/**
 * @route   POST /api/auth/login
 * @desc    Login user
 * @access  Public
 */
router.post('/login', login);

/**
 * @route   POST /api/auth/google
 * @desc    Sign in (or register) a user with a Google ID token
 * @access  Public
 */
router.post('/google', googleSignIn);

/**
 * @route   GET /api/auth/verify-email
 * @desc    Verify user email with token from email link
 * @access  Public
 */
router.get('/verify-email', verifyEmailAddress);

/**
 * @route   GET /api/auth/verify-email-change
 * @desc    Confirm a change of sign-in address using the token sent to the new address
 * @access  Public
 */
router.get('/verify-email-change', verifyEmailChange);

/**
 * @route   POST /api/auth/verify-email-change
 * @desc    Same confirmation for frontends that read the token and post it
 * @access  Public
 */
router.post('/verify-email-change', verifyEmailChange);

/**
 * @route   POST /api/auth/resend-verification
 * @desc    Resend verification email for unverified users
 * @access  Public
 */
router.post('/resend-verification', resendVerification);

/**
 * @route   POST /api/auth/logout
 * @desc    Logout user (invalidate token)
 * @access  Protected
 */
router.post('/logout', auth, logout);

/**
 * @route   POST /api/auth/forgot-password
 * @desc    Request password reset with email
 * @access  Public
 */
router.post('/forgot-password', forgotPassword);

/**
 * @route   POST /api/auth/reset-password
 * @desc    Reset password with token from email
 * @access  Public
 */
router.post('/reset-password', resetPassword);

module.exports = router;
