const {
  isGuestAccessEnabled,
  isValidGuestKey,
  createGuestSession
} = require('../services/guestService');

/**
 * Start a guest session from the shared test link.
 * @route POST /api/auth/test-access
 * @body {string} key - The key from /try?key=...
 */
const startGuestSession = async (req, res) => {
  try {
    // Off switch first: when the link is turned off it should not matter whether
    // the key is right.
    if (!isGuestAccessEnabled()) {
      return res.status(403).json({
        success: false,
        code: 'GUEST_ACCESS_DISABLED',
        message: 'This test link is no longer active. Please sign up to use Ask ADZA.'
      });
    }

    if (!isValidGuestKey(req.body.key)) {
      return res.status(401).json({
        success: false,
        code: 'INVALID_GUEST_KEY',
        message: 'This test link is not valid.'
      });
    }

    const result = await createGuestSession();
    return res.status(201).json(result);

  } catch (error) {
    console.error('Guest session error:', error);
    return res.status(500).json({
      success: false,
      message: 'Could not start a guest session. Please try again.'
    });
  }
};

module.exports = { startGuestSession };
