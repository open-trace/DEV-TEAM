const axios = require("axios");

// Base URL of the data team's RAG service, without any path
const AI_API_BASE_URL = process.env.AI_API_BASE_URL;

// Key the data team issued for this app. Every route except the public ones
// (/, /health, /ready, /docs) answers 401 without it.
const AI_API_KEY = process.env.AI_API_KEY;

// RAG retrieval + generation can be slow, so allow plenty of time.
const AI_TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS) || 120000;

// Feedback/session calls are small control-plane requests, so they should not
// wait anywhere near as long as a full RAG query.
const AI_CONTROL_TIMEOUT_MS = Number(process.env.AI_CONTROL_TIMEOUT_MS) || 10000;

// Each subscription plan has its own query route. The path is what locks the
// plan on the RAG side: a client cannot escalate tier through the request body.
const PLAN_QUERY_PATHS = {
  Free: "/query/free",
  Farmers: "/query/farmers",
  Government: "/query/government",
  Research: "/query/research",
  NGOs: "/query/ngos",
  Agribusinesses: "/query/agribusinesses",
  Integrated: "/query/integrated",
};

const buildUrl = (path) => {
  if (!AI_API_BASE_URL) {
    throw new Error("AI_API_BASE_URL is not configured");
  }

  return `${AI_API_BASE_URL.replace(/\/+$/, "")}${path}`;
};

const buildHeaders = (extra = {}) => {
  if (!AI_API_KEY) {
    throw new Error("AI_API_KEY is not configured");
  }

  return { "X-API-Key": AI_API_KEY, ...extra };
};

/**
 * Resolve the RAG query URL for a subscription plan.
 * Throws on an unknown plan rather than falling back to the generic /query
 * route, because an unrecognised plan means our own data is wrong and the
 * request would be rejected by the RAG's plan_type validation anyway.
 */
const resolveQueryUrl = (planType) => {
  const path = PLAN_QUERY_PATHS[planType];
  if (!path) {
    throw new Error(`Unknown subscription plan: ${planType}`);
  }

  return buildUrl(path);
};

const normalizeTokenUsage = (usage = {}) => {
  const inputTokens = usage.input_tokens ?? usage.prompt_tokens ?? 0;
  const outputTokens = usage.output_tokens ?? usage.completion_tokens ?? 0;

  return {
    inputTokens,
    outputTokens,
    totalTokens: usage.total_tokens ?? inputTokens + outputTokens,
  };
};

// How long to tell the user to wait after a 429 when the RAG sends no
// Retry-After header. Its limit is per minute, so a minute is always enough.
const DEFAULT_RETRY_AFTER_SECONDS = 60;

/**
 * An error carrying what the controller should send the app: the HTTP status,
 * a message safe to show the user, and a code the app can branch on.
 */
const appError = (statusCode, code, message, extra = {}) =>
  Object.assign(new Error(message), { statusCode, code, ...extra });

/**
 * Log an upstream failure with enough detail to debug it, then map it to the
 * error we are willing to show a user.
 */
const handleRagError = (error, context) => {
  console.error(`AI API Error (${context}):`, error.response?.data || error.message);
  console.error("Full error details:", {
    status: error.response?.status,
    statusText: error.response?.statusText,
    url: error.config?.url,
    data: error.response?.data,
  });

  const status = error.response?.status;

  // 401: our API key is missing or wrong. 403: the key is not allowed on that
  // plan route. Both are our setup, not the user's, so they see a plain outage.
  if (status === 401 || status === 403) {
    console.error("AI API rejected our API key. Check AI_API_KEY on the server.");
    return appError(
      503,
      "AI_UNAVAILABLE",
      "Ask ADZA is temporarily unavailable. Please try again later."
    );
  }

  // 422 means we sent a payload the RAG rejected (bad plan_type/category, or an
  // unexpected field). That is our bug, not the user's.
  if (status === 422) {
    return appError(
      502,
      "AI_REQUEST_INVALID",
      "AI request was rejected as invalid. Please contact support."
    );
  }

  // 429: this user sent more than 120 requests in the current minute. The RAG
  // says how long to wait in the Retry-After header.
  if (status === 429) {
    const retryAfter =
      Number(error.response.headers?.["retry-after"]) || DEFAULT_RETRY_AFTER_SECONDS;
    return appError(
      429,
      "AI_RATE_LIMITED",
      `You're sending messages too quickly. Please wait ${retryAfter} seconds and try again.`,
      { retryAfter }
    );
  }

  // Service unavailable (e.g. cold start / restarting)
  if (status === 503) {
    return appError(
      503,
      "AI_UNAVAILABLE",
      "AI service is temporarily unavailable. Please try again in a moment."
    );
  }

  return appError(502, "AI_ERROR", "Failed to get AI response");
};

/**
 * Send a question to the data team's RAG service and get an answer.
 *
 * Routes to the plan-scoped endpoint for the user's subscription.
 *
 * Conversation memory lives on the RAG side, in Redis, keyed by `sessionId`
 * (we use the chat id). Send the same id on every turn of a chat, including the
 * first, and the RAG loads the earlier turns itself. We never send prior turns:
 * the RAG rejects `chat_history` from this app with a 422. A chat idle for
 * longer than the RAG's session lifetime (7 days) carries on with the same id
 * but without memory of the earlier turns; `sessionFound` is false then.
 *
 * @param {object} params
 * @param {string} params.query - The user's question
 * @param {string} params.planType - Subscription plan, selects the RAG route
 * @param {object} params.userProfile - { country, plan_type, category }
 * @param {string} params.sessionId - Session id (we use the chat id). Required.
 * @param {string} params.userId - Our user id. Required: the RAG rejects the
 *   request without it, and its 120 requests/minute limit counts per user id.
 * @param {boolean} [params.includeTrace] - Ask the service for debug trace info
 * @returns {object} { answer, citations, acf, artifacts, usage, sessionId,
 *   sessionFound, langfuseTraceId, trace }
 */
exports.askAI = async ({
  query,
  planType,
  userProfile,
  sessionId,
  userId,
  includeTrace = false,
} = {}) => {
  const url = resolveQueryUrl(planType);

  // Catch these here with a clear message, instead of sending a request the
  // RAG will reject with a 422.
  if (!userId) {
    throw new Error("askAI requires a userId");
  }

  if (!sessionId) {
    throw new Error("askAI requires a sessionId");
  }

  try {
    // The RAG rejects unknown fields, so only send what its schema defines.
    const payload = {
      query,
      user_id: userId,
      session_id: sessionId,
      user_profile: userProfile,
      include_trace: includeTrace,
    };

    const response = await axios.post(url, payload, {
      headers: buildHeaders({ "Content-Type": "application/json" }),
      timeout: AI_TIMEOUT_MS,
    });

    const data = response.data || {};

    // A failed run comes back as HTTP 200 with `error` set. Treat it as a
    // failure: nothing is saved or charged, and the user gets a plain retry
    // message. The RAG's own error text is internal, so it goes to the log only.
    if (data.error) {
      console.error("AI API Error (query): run failed:", data.error);
      throw appError(
        502,
        "AI_ERROR",
        "Ask ADZA couldn't answer this question. Please try again."
      );
    }

    return {
      answer: data.answer,
      citations: Array.isArray(data.citations) ? data.citations : [],
      // Confidence signal (band, score, explanation) returned on every answer.
      acf: data.acf ?? null,
      // Downloadable exports, populated on Research/Agribusinesses/Integrated when the
      // user asked for one. Empty for every other plan.
      artifacts: Array.isArray(data.artifacts) ? data.artifacts : [],
      usage: normalizeTokenUsage(data.usage),
      sessionId: data.session_id ?? null,
      // False on a chat's first turn, and on a chat idle past the RAG's session
      // lifetime (its earlier turns are gone, so the answer has no memory of them).
      sessionFound: data.session_found === true,
      langfuseTraceId: data.langfuse_trace_id ?? null,
      // Only populated when includeTrace was requested; for debugging why an
      // answer came out the way it did, never for storing or returning to users.
      trace: data.trace ?? null,
    };
  } catch (error) {
    // An error we raised ourselves (a failed run in a 200 body) is already
    // labelled, and a request that never got a reply keeps its own message.
    // Only remap real HTTP error responses from the RAG.
    if (!error.response) {
      throw error;
    }

    throw handleRagError(error, "query");
  }
};

/**
 * Record a user's thumbs up/down against the Langfuse trace for an answer.
 *
 * @param {object} params
 * @param {string} params.traceId - langfuseTraceId stored with the answer
 * @param {number} params.score - 1 for thumbs up, 0 for thumbs down
 * @param {string|null} [params.comment] - Optional note (max 500 chars)
 */
exports.submitFeedback = async ({ traceId, score, comment = null }) => {
  try {
    const payload = { trace_id: traceId, score };
    if (comment) {
      payload.comment = comment;
    }

    await axios.post(buildUrl("/feedback"), payload, {
      headers: buildHeaders({ "Content-Type": "application/json" }),
      timeout: AI_CONTROL_TIMEOUT_MS,
    });
  } catch (error) {
    if (!error.response) {
      throw error;
    }

    // Langfuse not configured, or the trace id is unknown/expired upstream.
    if (error.response.status === 503) {
      console.error("AI API Error (feedback):", error.response?.data || error.message);
      throw appError(
        503,
        "FEEDBACK_UNAVAILABLE",
        "Feedback is temporarily unavailable. Please try again later."
      );
    }

    throw handleRagError(error, "feedback");
  }
};

/**
 * Get a fresh download link for an export the RAG produced earlier.
 *
 * Signed links last 24 hours, so we ask for a new one every time a user
 * downloads instead of trusting the link stored with the answer. This renews
 * the link only: once the file itself is removed from storage, there is
 * nothing left to sign.
 *
 * @param {object} params
 * @param {string} params.artifactId - `id` from the answer's artifacts
 * @param {string} params.filename - `filename` from the same artifact
 * @returns {{url: string, expiresInSeconds: number|null}|null} Fresh signed
 *   URL and how long it lasts, or null if the file no longer exists
 */
exports.refreshArtifactUrl = async ({ artifactId, filename }) => {
  try {
    const response = await axios.get(
      buildUrl(`/artifacts/${encodeURIComponent(artifactId)}/url`),
      {
        headers: buildHeaders(),
        params: { filename },
        timeout: AI_CONTROL_TIMEOUT_MS,
      }
    );

    const url = response.data?.url;
    if (!url) {
      return null;
    }

    return { url, expiresInSeconds: response.data.expires_in_seconds ?? null };
  } catch (error) {
    if (!error.response) {
      throw error;
    }

    // The file has been removed from storage, so there is nothing to re-sign.
    if (error.response.status === 404 || error.response.status === 410) {
      return null;
    }

    throw handleRagError(error, "artifact url");
  }
};

/**
 * Delete a conversation session from the RAG's server-side memory.
 *
 * Call when a chat is deleted so the conversation does not linger upstream.
 * Best-effort: failures are logged and swallowed, since losing a remote session
 * cleanup should never stop a user deleting their own chat.
 *
 * @param {string} sessionId - Session id (we use the chat id)
 */
exports.deleteSession = async (sessionId) => {
  if (!sessionId) {
    return;
  }

  try {
    await axios.delete(buildUrl(`/session/${encodeURIComponent(sessionId)}`), {
      headers: buildHeaders(),
      timeout: AI_CONTROL_TIMEOUT_MS,
    });
  } catch (error) {
    console.error(
      "AI API Error (delete session):",
      error.response?.data || error.message,
    );
  }
};
