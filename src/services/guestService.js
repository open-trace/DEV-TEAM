const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const prisma = require('../utils/prismaClient');
const { selectPlan } = require('./subscriptionService');

/**
 * Guest access for the shared test link (/try?key=...).
 *
 * Opening the link creates a throwaway account so a potential client can use the
 * app without signing up. Guests are ordinary users as far as the rest of the
 * backend is concerned: they start on the Free plan and own their own chats. The one
 * difference in billing is that they switch to any plan, Free included, instantly and
 * without Stripe, and cannot cancel (see the TEMPORARY blocks in stripeService.js).
 *
 * What marks them out is `provider: 'guest'`. That lets the few places that must
 * treat them differently (emails, account changes, the off switch) recognise them
 * without a schema change.
 *
 * This is temporary testing code. Turn it off with GUEST_ACCESS_ENABLED=false
 * before launch, and always before Stripe moves to live keys.
 */

const GUEST_PROVIDER = 'guest';

// The .invalid top-level domain is reserved and can never receive mail, so even if
// an email slipped past the guest checks it could not reach a real inbox.
const GUEST_EMAIL_DOMAIN = 'guest.invalid';

const DEFAULT_GUEST_TOKEN_EXPIRE = '30d';

/**
 * Whether the guest link is switched on. Anything other than the exact string
 * "true" counts as off, so a missing or mistyped setting fails closed.
 * @returns {boolean}
 */
const isGuestAccessEnabled = () => process.env.GUEST_ACCESS_ENABLED === 'true';

/**
 * Whether a user record belongs to a guest.
 * @param {object} user - Any user object carrying `provider`
 * @returns {boolean}
 */
const isGuestUser = (user) => user?.provider === GUEST_PROVIDER;

/**
 * Whether an email address is a guest's placeholder address. Used by the email
 * service, which only ever sees the address, never the user record.
 * @param {string} email - Recipient address
 * @returns {boolean}
 */
const isGuestEmail = (email) =>
  typeof email === 'string' && email.toLowerCase().endsWith(`@${GUEST_EMAIL_DOMAIN}`);

/**
 * Check the key from the shared link against GUEST_ACCESS_KEY.
 *
 * Both sides are hashed before comparing so the comparison takes the same time
 * whatever the input length, and an unset key never matches anything.
 *
 * @param {string} providedKey - Key sent by the /try page
 * @returns {boolean}
 */
const isValidGuestKey = (providedKey) => {
  const expectedKey = process.env.GUEST_ACCESS_KEY;

  if (!expectedKey || typeof providedKey !== 'string' || !providedKey) {
    return false;
  }

  const hash = (value) => crypto.createHash('sha256').update(value).digest();
  return crypto.timingSafeEqual(hash(providedKey), hash(expectedKey));
};

/**
 * Sign a login token for a guest. Same payload as a normal login, so the existing
 * auth middleware accepts it, but with its own lifetime: a guest has no password to
 * log back in with, so the token has to last for the whole testing period.
 *
 * @param {string} userId - Guest user's ID
 * @returns {string} JWT
 */
const generateGuestToken = (userId) =>
  jwt.sign(
    { userId },
    process.env.JWT_SECRET,
    { expiresIn: process.env.GUEST_TOKEN_EXPIRE || DEFAULT_GUEST_TOKEN_EXPIRE }
  );

/**
 * Create a guest account and log it in.
 *
 * The guest:
 * - has a random address on a domain that cannot receive mail, and no password
 * - counts as verified, and has onboarding marked done so they go straight in
 * - has no country, so the existing country screen asks them once (the AI service
 *   uses the real country for its access rules)
 * - starts on an active Free plan, exactly like a real user who picked Free
 *
 * @returns {object} { success, token, user, message } - same shape as login
 */
const createGuestSession = async () => {
  const guestId = crypto.randomBytes(8).toString('hex');

  const user = await prisma.user.create({
    data: {
      email: `guest-${guestId}@${GUEST_EMAIL_DOMAIN}`,
      name: 'Guest',
      provider: GUEST_PROVIDER,
      emailVerified: true,
      // Opens the onboarding gate. The acknowledgements record says these are
      // guests rather than claiming they accepted each policy on the form.
      termsAcceptedAt: new Date(),
      acknowledgements: { guestAccess: true }
    }
  });

  try {
    await selectPlan(user.id, 'Free');
  } catch (error) {
    // Without a plan the guest could not use the app at all, so do not leave a
    // half-made account behind. Deleting the user cascades to anything attached.
    // A failed cleanup is logged but not thrown, so the plan error below stays the
    // one that gets reported.
    await prisma.user
      .delete({ where: { id: user.id } })
      .catch((cleanupError) => console.error('Guest cleanup failed:', cleanupError));
    throw error;
  }

  return {
    success: true,
    token: generateGuestToken(user.id),
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      country: user.country,
      createdAt: user.createdAt,
      isGuest: true
    },
    message: 'Guest session started'
  };
};

module.exports = {
  GUEST_PROVIDER,
  isGuestAccessEnabled,
  isGuestUser,
  isGuestEmail,
  isValidGuestKey,
  createGuestSession
};
