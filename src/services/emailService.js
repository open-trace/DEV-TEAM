const nodemailer = require("nodemailer");
const { isGuestEmail } = require("./guestService");

let transporterPromise = null;

// Where the links in our emails point. The product is Ask ADZA, so every link and
// every mention of the product uses that name; OpenTrace Africa is named in the
// footer as the organisation behind it, which is the relationship testers found
// confusing when the emails said OpenTrace and the links said Ask ADZA.
const WEB_BASE_URL = process.env.WEB_BASE_URL || "https://askadza.com";
const PRODUCT_NAME = "Ask ADZA";
const FOOTER_TEXT = `${PRODUCT_NAME} is built by OpenTrace Africa.`;
const COPYRIGHT_TEXT = "© OpenTrace Africa. All rights reserved.";

// Hosted on the OpenTrace website rather than attached, so emails stay small. If this
// file is moved or deleted there, the logo disappears from every email; the alt text
// still names the sender.
const LOGO_URL = "https://opentrace.africa/wp-content/uploads/2026/09/Opentrace-Logo.png";

// OpenTrace brand colours, from the website's email template. The button uses a darker
// green than the accent: white text on the accent green is too faint to read.
const COLORS = {
  page: "#f2f5f3",
  card: "#ffffff",
  tint: "#eaf7ee",
  tintBorder: "#dce9e0",
  accent: "#6bdc89",
  button: "#1f7a3a",
  heading: "#17201c",
  body: "#58615c",
  muted: "#68736c",
};

const getFromEmail = () =>
  process.env.MAIL_FROM || `${PRODUCT_NAME} <no-reply@askadza.com>`;

/**
 * Build a reusable transporter
 */
const createTransporter = async () => {
  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, NODE_ENV } =
    process.env;

  // Use custom SMTP credentials if provided
  if (SMTP_HOST && SMTP_PORT && SMTP_USER && SMTP_PASS) {
    return nodemailer.createTransport({
      host: SMTP_HOST,
      port: Number(SMTP_PORT),
      secure: SMTP_SECURE === "true",
      auth: {
        user: SMTP_USER,
        pass: SMTP_PASS,
      },
    });
  }

  // Fallback to Ethereal in non-production environments
  if (NODE_ENV !== "production") {
    const testAccount = await nodemailer.createTestAccount();

    return nodemailer.createTransport({
      host: "smtp.ethereal.email",
      port: 587,
      secure: false,
      auth: {
        user: testAccount.user,
        pass: testAccount.pass,
      },
    });
  }

  throw new Error("SMTP configuration is missing in production environment.");
};

const getTransporter = async () => {
  if (!transporterPromise) {
    transporterPromise = createTransporter();
  }

  return transporterPromise;
};

const escapeHtml = (value) =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/**
 * Format a date for display in an email, e.g. "16 October 2026".
 */
const formatDate = (date) => {
  const parsed = date instanceof Date ? date : new Date(date);

  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return parsed.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
};

/**
 * Format a date and time for display, e.g. "25 September 2026 at 14:32 UTC". Times are
 * shown in UTC because we do not know the reader's timezone, and a labelled time they
 * can convert beats an unlabelled one they may misread.
 */
const formatDateTime = (date) => {
  const parsed = date instanceof Date ? date : new Date(date);

  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  const day = parsed.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  const time = parsed.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });

  return `${day} at ${time} UTC`;
};

const formatPrice = (price) => `$${Number(price || 0).toFixed(2)}`;

const greeting = (name) => `Hello${name ? ` ${name}` : ""},`;

/**
 * Render one email in both HTML and plain text.
 *
 * Every email carries a plain-text alternative: some clients show it instead of the
 * HTML, and an HTML-only message is treated as a spam signal by several providers,
 * which is part of why verification emails were landing in spam.
 *
 * The HTML is built from tables with inline styles because that is what email clients
 * reliably render: Outlook and Gmail ignore or strip most modern CSS. The one <style>
 * block only tightens spacing on phones, and the email still reads if it is dropped.
 *
 * @param {string} params.label - Small category line above the heading, may be null
 * @param {string} params.heading - Title shown at the top of the email
 * @param {string} params.name - Recipient's name, may be null
 * @param {string[]} params.lines - Paragraphs of body text
 * @param {object} params.button - Optional { label, url } call to action
 * @returns {object} { html, text }
 */
const renderEmail = ({ label = null, heading, name, lines = [], button = null }) => {
  const paragraph = (content, extraStyle = "") =>
    `<p style="margin:0 0 16px; color:${COLORS.body}; font-size:15px; line-height:25px;${extraStyle}">${content}</p>`;

  const htmlLabel = label
    ? `<p style="margin:0 0 8px; color:${COLORS.accent}; font-size:13px; font-weight:bold; line-height:20px; letter-spacing:1.5px; text-transform:uppercase;">${escapeHtml(label)}</p>`
    : "";

  const htmlLines = lines.map((line) => paragraph(escapeHtml(line))).join("\n              ");

  // The button is a table cell rather than a styled link so Outlook keeps its colour and
  // padding. The plain link underneath is for clients that block or break the button.
  const htmlButton = button
    ? `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:8px 0 24px;">
                <tr>
                  <td align="center" bgcolor="${COLORS.button}" style="background-color:${COLORS.button}; border-radius:8px;">
                    <a href="${escapeHtml(button.url)}" style="display:inline-block; padding:13px 26px; color:#ffffff; font-size:15px; font-weight:bold; line-height:20px; text-decoration:none; border-radius:8px;">${escapeHtml(button.label)}</a>
                  </td>
                </tr>
              </table>
              ${paragraph(
                `If the button does not work, copy this link into your browser:<br><a href="${escapeHtml(button.url)}" style="color:${COLORS.button}; word-break:break-all;">${escapeHtml(button.url)}</a>`,
                " font-size:13px; line-height:20px;"
              )}`
    : "";

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(heading)}</title>
  <style>
    @media only screen and (max-width: 620px) {
      .email-outer { padding: 12px 6px !important; }
      .email-container { border-radius: 10px !important; }
      .mobile-padding { padding-left: 16px !important; padding-right: 16px !important; }
      .header-padding { padding: 24px 16px !important; }
      .email-heading { font-size: 23px !important; line-height: 30px !important; }
      .email-logo { width: 155px !important; }
    }
  </style>
</head>
<body style="margin:0; padding:0; background-color:${COLORS.page}; font-family:Arial, Helvetica, sans-serif; color:${COLORS.heading};">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%; background-color:${COLORS.page};">
    <tr>
      <td align="center" class="email-outer" style="padding:40px 15px;">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" class="email-container" style="width:100%; max-width:600px; background-color:${COLORS.card}; border-radius:16px; overflow:hidden; box-shadow:0 8px 30px rgba(0,0,0,0.08);">
          <tr>
            <td align="center" class="header-padding" style="padding:30px 25px; background-color:${COLORS.tint};">
              <img src="${LOGO_URL}" alt="OpenTrace" width="180" class="email-logo" style="display:block; width:180px; max-width:100%; height:auto; border:0;">
            </td>
          </tr>
          <tr>
            <td class="mobile-padding" style="padding:38px 35px 10px;">
              ${htmlLabel}
              <h1 class="email-heading" style="margin:0; color:${COLORS.heading}; font-size:26px; font-weight:700; line-height:34px;">${escapeHtml(heading)}</h1>
            </td>
          </tr>
          <tr>
            <td class="mobile-padding" style="padding:20px 35px 22px;">
              <p style="margin:0 0 16px; color:${COLORS.heading}; font-size:16px; line-height:26px;">${escapeHtml(greeting(name))}</p>
              ${htmlLines}
              ${htmlButton}
            </td>
          </tr>
          <tr>
            <td align="center" class="mobile-padding" style="padding:25px 30px; background-color:${COLORS.tint}; border-top:1px solid ${COLORS.tintBorder};">
              <p style="margin:0 0 6px; color:#445149; font-size:13px; line-height:20px;">${escapeHtml(FOOTER_TEXT)}</p>
              <p style="margin:0; color:${COLORS.muted}; font-size:12px; line-height:19px;">${escapeHtml(COPYRIGHT_TEXT)}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const textButton = button ? [`${button.label}: ${button.url}`] : [];

  const text = [
    heading,
    "",
    greeting(name),
    "",
    ...lines,
    ...(textButton.length ? ["", ...textButton] : []),
    "",
    "---",
    FOOTER_TEXT,
    COPYRIGHT_TEXT,
  ].join("\n");

  return { html, text };
};

/**
 * Send one email and log the Ethereal preview link in development.
 */
const sendEmail = async ({ toEmail, subject, label, heading, name, lines, button }) => {
  // Guest accounts from the test link have placeholder addresses nobody reads.
  // Every email goes through here, so this one check covers all of them.
  if (isGuestEmail(toEmail)) {
    return { info: null, previewUrl: null, skipped: true };
  }

  const transporter = await getTransporter();
  const { html, text } = renderEmail({ label, heading, name, lines, button });

  const info = await transporter.sendMail({
    from: getFromEmail(),
    to: toEmail,
    subject,
    text,
    html,
  });

  const previewUrl = nodemailer.getTestMessageUrl(info);

  // Useful for development when using Ethereal
  if (previewUrl) {
    console.log("Email preview URL:", previewUrl);
  }

  return { info, previewUrl };
};

/**
 * Send a notification email without letting a mail failure break the action that
 * triggered it. A user must still end up with their new plan, their new password or
 * their deleted account even if our mail server is down.
 *
 * @param {string} description - What the email is, for the log line
 * @param {object} params - Arguments for sendEmail
 * @returns {object} { sent, previewUrl }
 */
const sendNotificationEmail = async (description, params) => {
  try {
    const { previewUrl } = await sendEmail(params);
    return { sent: true, previewUrl };
  } catch (error) {
    console.error(`Failed to send ${description} email:`, error);
    return { sent: false, previewUrl: null };
  }
};

/**
 * Send verification email with a one-time verification link.
 */
const sendVerificationEmail = async ({ toEmail, name, verificationToken }) =>
  sendEmail({
    toEmail,
    name,
    subject: `Verify your email address for ${PRODUCT_NAME}`,
    label: "Account verification",
    heading: `Welcome to ${PRODUCT_NAME}`,
    lines: [
      "Please verify your email to activate your account.",
      "This link expires in 24 hours.",
      "If you did not create this account, you can safely ignore this email.",
    ],
    button: {
      label: "Verify Email",
      url: `${WEB_BASE_URL}/verify-email?token=${encodeURIComponent(verificationToken)}`,
    },
  });

/**
 * Send password reset email with a one-time reset link.
 */
const sendPasswordResetEmail = async ({ toEmail, name, resetToken }) =>
  sendEmail({
    toEmail,
    name,
    subject: `Reset your ${PRODUCT_NAME} password`,
    label: "Account security",
    heading: "Password reset request",
    lines: [
      "We received a request to reset your password.",
      "This link expires in 1 hour.",
      "If you did not request a password reset, you can safely ignore this email.",
    ],
    button: {
      label: "Reset Password",
      url: `${WEB_BASE_URL}/reset-password?token=${encodeURIComponent(resetToken)}`,
    },
  });

/**
 * Tell the user a payment method was added to their account.
 */
const sendPaymentMethodAddedEmail = async ({ toEmail, name, cardBrand, last4 }) => {
  // Stripe sends the brand lowercase ("visa"), which reads as a typo in a sentence.
  const brand = cardBrand
    ? `${cardBrand.charAt(0).toUpperCase()}${cardBrand.slice(1)}`
    : null;

  const cardDescription = last4
    ? `${brand ? `${brand} card` : "Card"} ending in ${last4}`
    : "A new payment method";

  return sendNotificationEmail("payment method added", {
    toEmail,
    name,
    subject: `A payment method was added to your ${PRODUCT_NAME} account`,
    label: "Billing",
    heading: "New payment method added",
    lines: [
      `${cardDescription} was added to your ${PRODUCT_NAME} account.`,
      "If you added this, no action is needed.",
      "If you did not add it, reset your password immediately and review your subscription settings.",
    ],
    button: {
      label: "Review your account",
      url: `${WEB_BASE_URL}/settings`,
    },
  });
};

/**
 * Tell the user their plan changed. Dates are unchanged by a plan change: only the
 * plan and the amount change, and the new amount applies from the next billing date.
 */
const sendSubscriptionChangedEmail = async ({
  toEmail,
  name,
  planType,
  price,
  billingFrequency,
  renewalDate,
}) => {
  const nextBilling = formatDate(renewalDate);

  return sendNotificationEmail("subscription changed", {
    toEmail,
    name,
    subject: `Your ${PRODUCT_NAME} plan is now ${planType}`,
    label: "Billing",
    heading: "Your plan has been updated",
    lines: [
      `You are now on the ${planType} plan at ${formatPrice(price)} ${billingFrequency || "monthly"}.`,
      nextBilling
        ? `Your next payment is due on ${nextBilling}.`
        : "Your plan is active now.",
      "If you did not make this change, reset your password immediately.",
    ],
    button: {
      label: "View your subscription",
      url: `${WEB_BASE_URL}/settings`,
    },
  });
};

/**
 * Tell the user their subscription was cancelled, either at the end of the paid
 * period or immediately for an account that was already past due.
 */
const sendSubscriptionCancelledEmail = async ({
  toEmail,
  name,
  planType,
  expiresAt,
  endsImmediately = false,
}) => {
  const endDate = formatDate(expiresAt);

  return sendNotificationEmail("subscription cancelled", {
    toEmail,
    name,
    subject: `Your ${PRODUCT_NAME} subscription has been cancelled`,
    label: "Billing",
    heading: "Subscription cancelled",
    lines: [
      `Your ${planType || "paid"} subscription has been cancelled and will not renew.`,
      endsImmediately
        ? "Your account has returned to the Free plan."
        : endDate
          ? `You keep access until ${endDate}, after which your account returns to the Free plan.`
          : "You keep access until the end of the current billing period, after which your account returns to the Free plan.",
      "If you did not request this, reset your password immediately.",
    ],
    button: {
      label: "View your subscription",
      url: `${WEB_BASE_URL}/settings`,
    },
  });
};

/**
 * Tell the user their subscription has ended and the account is back on Free.
 */
const sendSubscriptionEndedEmail = async ({ toEmail, name }) =>
  sendNotificationEmail("subscription ended", {
    toEmail,
    name,
    subject: `Your ${PRODUCT_NAME} subscription has ended`,
    label: "Billing",
    heading: "Your subscription has ended",
    lines: [
      "Your paid subscription has ended and your account is now on the Free plan.",
      "You can subscribe again at any time from your settings.",
    ],
    button: {
      label: "Choose a plan",
      url: `${WEB_BASE_URL}/settings`,
    },
  });

/**
 * Tell the user their password changed. Sent after both a reset and a change made
 * from the profile page: if it was not them, this email is how they find out.
 */
const sendPasswordChangedEmail = async ({ toEmail, name }) =>
  sendNotificationEmail("password changed", {
    toEmail,
    name,
    subject: `Your ${PRODUCT_NAME} password was changed`,
    label: "Account security",
    heading: "Your password was changed",
    lines: [
      `The password for your ${PRODUCT_NAME} account was changed.`,
      "If you made this change, no action is needed.",
      "If you did not make this change, reset your password immediately to regain control of the account.",
    ],
    button: {
      label: "Reset your password",
      url: `${WEB_BASE_URL}/forgot-password`,
    },
  });

/**
 * Ask the owner of a proposed new address to confirm it. Sent to the new address, and
 * the account only moves there once this link is clicked, so a typo or someone else's
 * address can never take over an account.
 */
const sendEmailChangeVerificationEmail = async ({
  toEmail,
  name,
  currentEmail,
  changeToken,
}) =>
  sendEmail({
    toEmail,
    name,
    subject: `Confirm your new email address for ${PRODUCT_NAME}`,
    label: "Account security",
    heading: "Confirm your new email address",
    lines: [
      `A request was made to change the ${PRODUCT_NAME} sign-in address from ${currentEmail} to this one.`,
      "Confirm it below to complete the change. Until then, the account keeps using the old address.",
      "This link expires in 24 hours.",
      "If you were not expecting this, you can safely ignore this email.",
    ],
    button: {
      label: "Confirm Email Address",
      url: `${WEB_BASE_URL}/verify-email-change?token=${encodeURIComponent(changeToken)}`,
    },
  });

/**
 * Warn the current address that someone asked to move the account elsewhere. Sent as
 * soon as the change is requested, so the owner can act before it takes effect.
 */
const sendEmailChangeRequestedEmail = async ({ toEmail, name, newEmail }) =>
  sendNotificationEmail("email change requested", {
    toEmail,
    name,
    subject: `A request to change your ${PRODUCT_NAME} email address`,
    label: "Account security",
    heading: "Email address change requested",
    lines: [
      `Someone asked to change the email address on your ${PRODUCT_NAME} account to ${newEmail}.`,
      "The change only happens once that address is confirmed. Your account still uses this address.",
      "If you made this request, no action is needed.",
      "If you did not, reset your password immediately: whoever asked for this has access to your account.",
    ],
    button: {
      label: "Reset your password",
      url: `${WEB_BASE_URL}/forgot-password`,
    },
  });

/**
 * Tell the user their sign-in email changed. Sent to the old address as well as the
 * new one, because the old address is the one an attacker would be locking out.
 */
const sendEmailChangedEmail = async ({ toEmail, name, previousEmail, newEmail }) =>
  sendNotificationEmail("email changed", {
    toEmail,
    name,
    subject: `The email address on your ${PRODUCT_NAME} account was changed`,
    label: "Account security",
    heading: "Your email address was changed",
    lines: [
      `The email address on your ${PRODUCT_NAME} account was changed from ${previousEmail} to ${newEmail}.`,
      "Sign in from now on with the new address.",
      "If you did not make this change, reset your password immediately.",
    ],
    button: {
      label: "Reset your password",
      url: `${WEB_BASE_URL}/forgot-password`,
    },
  });

/**
 * Tell the user their account was signed in to from a device we have not seen before.
 */
const sendNewDeviceLoginEmail = async ({
  toEmail,
  name,
  device,
  ipAddress,
  signedInAt,
}) => {
  const when = signedInAt ? formatDateTime(signedInAt) : null;
  const details = [
    device ? `Device: ${device}` : null,
    ipAddress ? `IP address: ${ipAddress}` : null,
    when ? `Time: ${when}` : null,
  ].filter(Boolean);

  return sendNotificationEmail("new device login", {
    toEmail,
    name,
    subject: `New sign-in to your ${PRODUCT_NAME} account`,
    label: "Account security",
    heading: "New sign-in to your account",
    lines: [
      `Your ${PRODUCT_NAME} account was signed in to from a device we have not seen before.`,
      ...details,
      "If this was you, no action is needed.",
      "If it was not you, reset your password immediately.",
    ],
    button: {
      label: "Reset your password",
      url: `${WEB_BASE_URL}/forgot-password`,
    },
  });
};

/**
 * Confirm an account was deleted. Sent before the account is removed, because after
 * that we no longer hold the address to send it to.
 */
const sendAccountDeletedEmail = async ({ toEmail, name }) =>
  sendNotificationEmail("account deleted", {
    toEmail,
    name,
    subject: `Your ${PRODUCT_NAME} account has been deleted`,
    label: "Account",
    heading: "Your account has been deleted",
    lines: [
      `Your ${PRODUCT_NAME} account, your chat history and any active subscription have been deleted. Your subscription will not be charged again.`,
      "If you did not request this, contact us by replying to this email.",
    ],
  });

module.exports = {
  sendVerificationEmail,
  sendPasswordResetEmail,
  sendPaymentMethodAddedEmail,
  sendSubscriptionChangedEmail,
  sendSubscriptionCancelledEmail,
  sendSubscriptionEndedEmail,
  sendPasswordChangedEmail,
  sendEmailChangeVerificationEmail,
  sendEmailChangeRequestedEmail,
  sendEmailChangedEmail,
  sendNewDeviceLoginEmail,
  sendAccountDeletedEmail,
};
