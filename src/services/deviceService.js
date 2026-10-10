const crypto = require('crypto');
const prisma = require('../utils/prismaClient');
const { sendNewDeviceLoginEmail } = require('./emailService');

/**
 * Identify the device a request came from.
 *
 * A device id sent by the client is used when present, because it survives browser
 * updates that change the user agent. Otherwise the user agent is all we have. That
 * is a weak signal - two people on the same browser and operating system look alike
 * to us - so this recognises browsers rather than machines, and errs towards sending
 * an alert rather than staying quiet.
 *
 * The value is hashed: it identifies the device without storing what someone uses.
 *
 * @param {string} userAgent - User agent header, may be missing
 * @param {string} deviceId - Client-supplied device id, may be missing
 * @returns {string} Stable hash for this device
 */
const buildDeviceKey = (userAgent, deviceId) => {
  const source = deviceId || userAgent || 'unknown-device';
  return crypto.createHash('sha256').update(source).digest('hex');
};

/**
 * Turn a user agent into something a person can recognise, e.g. "Chrome on Windows".
 * Only the common cases are named; anything else falls back to the raw user agent so
 * the email still tells the owner something useful.
 * @param {string} userAgent - User agent header, may be missing
 * @returns {string} Readable device description
 */
const describeDevice = (userAgent) => {
  if (!userAgent) {
    return 'Unknown device';
  }

  // Order matters: Edge and Opera also carry "Chrome" in their user agents, and
  // Chrome carries "Safari", so the more specific names have to be checked first.
  const browsers = [
    ['Edg/', 'Edge'],
    ['OPR/', 'Opera'],
    ['Firefox/', 'Firefox'],
    ['Chrome/', 'Chrome'],
    ['Safari/', 'Safari']
  ];

  const systems = [
    ['Windows', 'Windows'],
    ['Android', 'Android'],
    ['iPhone', 'iPhone'],
    ['iPad', 'iPad'],
    ['Mac OS X', 'Mac'],
    ['Linux', 'Linux']
  ];

  const browser = browsers.find(([marker]) => userAgent.includes(marker))?.[1];
  const system = systems.find(([marker]) => userAgent.includes(marker))?.[1];

  if (browser && system) {
    return `${browser} on ${system}`;
  }

  return browser || system || userAgent.slice(0, 100);
};

/**
 * Pull the client's IP from the request. Behind cPanel's proxy the real address is in
 * x-forwarded-for, whose first entry is the original client.
 * @param {object} req - Express request
 * @returns {string|null} Client IP
 */
const getClientIp = (req) => {
  const forwarded = req.headers['x-forwarded-for'];

  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }

  return req.ip || null;
};

/**
 * Record the device behind a successful login and alert the owner about a new one.
 *
 * The first device an account ever signs in from is recorded silently: it is the
 * person who just registered, and an alert about their own first login is noise.
 *
 * Never throws. A login must succeed even when this bookkeeping fails, so problems
 * are logged and swallowed.
 *
 * @param {object} params.user - { id, email, name }
 * @param {object} params.req - Express request the login came in on
 * @returns {object} { isNewDevice }
 */
const recordLoginDevice = async ({ user, req }) => {
  try {
    if (!user?.id) {
      return { isNewDevice: false };
    }

    const userAgent = req.headers['user-agent'] || null;
    const deviceId = req.headers['x-device-id'] || null;
    const deviceKey = buildDeviceKey(userAgent, deviceId);
    const label = describeDevice(userAgent);
    const lastIp = getClientIp(req);

    const existingDevice = await prisma.loginDevice.findUnique({
      where: { userId_deviceKey: { userId: user.id, deviceKey } }
    });

    if (existingDevice) {
      await prisma.loginDevice.update({
        where: { id: existingDevice.id },
        data: { label, lastIp, lastSeenAt: new Date() }
      });

      return { isNewDevice: false };
    }

    const knownDeviceCount = await prisma.loginDevice.count({
      where: { userId: user.id }
    });

    await prisma.loginDevice.create({
      data: { userId: user.id, deviceKey, label, lastIp }
    });

    // Nothing to compare against on the very first login, so there is nothing to warn
    // about: the account has only ever been used from this one device.
    if (knownDeviceCount === 0) {
      return { isNewDevice: false };
    }

    if (user.email) {
      await sendNewDeviceLoginEmail({
        toEmail: user.email,
        name: user.name,
        device: label,
        ipAddress: lastIp,
        signedInAt: new Date()
      });
    }

    return { isNewDevice: true };
  } catch (error) {
    console.error('Record login device error:', error);
    return { isNewDevice: false };
  }
};

module.exports = {
  recordLoginDevice,
  describeDevice,
  buildDeviceKey,
  getClientIp
};
