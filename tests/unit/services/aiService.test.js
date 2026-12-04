// Unit tests for the AI service
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

process.env.AI_API_BASE_URL = 'https://rag.example.test/';
process.env.AI_TIMEOUT_MS = '15000';
process.env.AI_CONTROL_TIMEOUT_MS = '5000';
process.env.AI_SESSION_TTL_SECONDS = '3600';

let postCalls = [];
let deleteCalls = [];
let postResponse;
let postError;
let deleteError;

const axiosMock = {
  post: async (...args) => {
    postCalls.push(args);

    if (postError) {
      throw postError;
    }

    return postResponse;
  },

  delete: async (...args) => {
    deleteCalls.push(args);

    if (deleteError) {
      throw deleteError;
    }

    return {};
  }
};

const originalLoad = Module._load;

Module._load = function (request, parent, isMain) {
  if (
    request === 'axios' &&
    parent &&
    parent.filename &&
    parent.filename.endsWith('/src/services/aiService.js')
  ) {
    return axiosMock;
  }

  return originalLoad.call(this, request, parent, isMain);
};

const aiService = require('../../../src/services/aiService');

Module._load = originalLoad;

const {
  isSessionLikelyExpired,
  askAI,
  submitFeedback,
  deleteSession
} = aiService;

function resetMocks() {
  postCalls = [];
  deleteCalls = [];
  postResponse = { data: { answer: 'Test answer' } };
  postError = null;
  deleteError = null;
}

async function silenceConsoleError(callback) {
  const originalConsoleError = console.error;
  console.error = () => {};

  try {
    return await callback();
  } finally {
    console.error = originalConsoleError;
  }
}

// -----------------------------------------------------------------------------
// isSessionLikelyExpired
// -----------------------------------------------------------------------------

test('treats a missing activity timestamp as expired', () => {
  assert.equal(isSessionLikelyExpired(null), true);
  assert.equal(isSessionLikelyExpired(undefined), true);
});

test('treats an invalid activity timestamp as expired', () => {
  assert.equal(isSessionLikelyExpired('not-a-date'), true);
});

test('treats an old session as expired', () => {
  const lastActivity = new Date(Date.now() - 56 * 60 * 1000);

  assert.equal(isSessionLikelyExpired(lastActivity), true);
});

test('treats a recently active session as valid', () => {
  const lastActivity = new Date(Date.now() - 10 * 60 * 1000);

  assert.equal(isSessionLikelyExpired(lastActivity), false);
});

test('accepts a valid date string for the activity timestamp', () => {
  const lastActivity = new Date(Date.now() - 10 * 60 * 1000).toISOString();

  assert.equal(isSessionLikelyExpired(lastActivity), false);
});

test('does not treat a future activity timestamp as expired', () => {
  const lastActivity = new Date(Date.now() + 10 * 60 * 1000);

  assert.equal(isSessionLikelyExpired(lastActivity), false);
});

// -----------------------------------------------------------------------------
// askAI
// -----------------------------------------------------------------------------

test('sends a query to the correct plan-specific endpoint', async () => {
  resetMocks();

  const planPaths = {
    Free: '/query/free',
    Farmers: '/query/farmers',
    Government: '/query/government',
    NGOs: '/query/ngos',
    Agribusinesses: '/query/agribusinesses',
    Integrated: '/query/integrated'
  };

  for (const [planType, path] of Object.entries(planPaths)) {
    await askAI({
      query: 'How can I improve my farming?',
      planType,
      userProfile: { country: 'Kenya', plan_type: planType }
    });

    assert.equal(
      postCalls.at(-1)[0],
      `https://rag.example.test${path}`
    );
  }

  assert.equal(postCalls.length, Object.keys(planPaths).length);
});

test('removes trailing slashes from the configured API base URL', async () => {
  resetMocks();

  await askAI({
    query: 'Test question',
    planType: 'Free',
    userProfile: {}
  });

  assert.equal(postCalls[0][0], 'https://rag.example.test/query/free');
});

test('sends the expected query payload and request configuration', async () => {
  resetMocks();

  const userProfile = {
    country: 'Kenya',
    plan_type: 'Free',
    category: 'Farmers'
  };

  await askAI({
    query: 'How do I improve my crops?',
    planType: 'Free',
    userProfile
  });

  const [url, payload, config] = postCalls[0];

  assert.equal(url, 'https://rag.example.test/query/free');
  assert.deepEqual(payload, {
    query: 'How do I improve my crops?',
    user_profile: userProfile,
    include_trace: false
  });
  assert.deepEqual(config.headers, {
    'Content-Type': 'application/json'
  });
  assert.equal(config.timeout, 15000);
});

test('includes the session ID when supplied', async () => {
  resetMocks();

  await askAI({
    query: 'Follow-up question',
    planType: 'Farmers',
    userProfile: {},
    sessionId: 'chat-session-123'
  });

  assert.equal(postCalls[0][1].session_id, 'chat-session-123');
  assert.equal('chat_history' in postCalls[0][1], false);
});

test('includes chat history instead of a session ID when supplied', async () => {
  resetMocks();

  const chatHistory = [
    { role: 'user', content: 'Previous question' },
    { role: 'assistant', content: 'Previous answer' }
  ];

  await askAI({
    query: 'Next question',
    planType: 'Farmers',
    userProfile: {},
    chatHistory
  });

  assert.deepEqual(postCalls[0][1].chat_history, chatHistory);
  assert.equal('session_id' in postCalls[0][1], false);
});

test('rejects requests containing both session ID and chat history', async () => {
  resetMocks();

  await assert.rejects(
    askAI({
      query: 'Question',
      planType: 'Free',
      userProfile: {},
      sessionId: 'session-123',
      chatHistory: [{ role: 'user', content: 'Previous question' }]
    }),
    {
      message: 'askAI accepts either sessionId or chatHistory, not both'
    }
  );

  assert.equal(postCalls.length, 0);
});

test('includes the user ID and trace option when supplied', async () => {
  resetMocks();

  await askAI({
    query: 'Question',
    planType: 'Government',
    userProfile: {},
    userId: 'user-123',
    includeTrace: true
  });

  assert.equal(postCalls[0][1].user_id, 'user-123');
  assert.equal(postCalls[0][1].include_trace, true);
});

test('does not include an empty user ID in the request payload', async () => {
  resetMocks();

  await askAI({
    query: 'Question',
    planType: 'Free',
    userProfile: {},
    userId: ''
  });

  assert.equal('user_id' in postCalls[0][1], false);
});

test('rejects an unknown subscription plan without making a request', async () => {
  resetMocks();

  await assert.rejects(
    askAI({
      query: 'Question',
      planType: 'Unknown',
      userProfile: {}
    }),
    {
      message: 'Unknown subscription plan: Unknown'
    }
  );

  assert.equal(postCalls.length, 0);
});

test('returns the normalized AI response', async () => {
  resetMocks();

  postResponse = {
    data: {
      answer: 'Your crops need adequate water.',
      citations: [{ title: 'Agriculture guide' }],
      acf: { band: 'high', score: 0.95 },
      artifacts: [{ name: 'crop-report.pdf' }],
      usage: {
        input_tokens: 20,
        output_tokens: 30,
        total_tokens: 50
      },
      session_id: 'session-456',
      langfuse_trace_id: 'trace-789',
      trace: { steps: [] }
    }
  };

  const result = await askAI({
    query: 'How should I water crops?',
    planType: 'Farmers',
    userProfile: {},
    includeTrace: true
  });

  assert.deepEqual(result, {
    answer: 'Your crops need adequate water.',
    citations: [{ title: 'Agriculture guide' }],
    acf: { band: 'high', score: 0.95 },
    artifacts: [{ name: 'crop-report.pdf' }],
    usage: {
      inputTokens: 20,
      outputTokens: 30,
      totalTokens: 50
    },
    sessionId: 'session-456',
    langfuseTraceId: 'trace-789',
    trace: { steps: [] }
  });
});

test('normalizes legacy token usage field names', async () => {
  resetMocks();

  postResponse = {
    data: {
      answer: 'Answer',
      usage: {
        prompt_tokens: 12,
        completion_tokens: 18
      }
    }
  };

  const result = await askAI({
    query: 'Question',
    planType: 'Free',
    userProfile: {}
  });

  assert.deepEqual(result.usage, {
    inputTokens: 12,
    outputTokens: 18,
    totalTokens: 30
  });
});

test('uses default values when optional response fields are missing', async () => {
  resetMocks();

  postResponse = {
    data: {
      answer: 'Answer'
    }
  };

  const result = await askAI({
    query: 'Question',
    planType: 'Free',
    userProfile: {}
  });

  assert.deepEqual(result, {
    answer: 'Answer',
    citations: [],
    acf: null,
    artifacts: [],
    usage: {
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0
    },
    sessionId: null,
    langfuseTraceId: null,
    trace: null
  });
});

test('rejects an error returned inside a successful API response', async () => {
  resetMocks();

  postResponse = {
    data: {
      error: 'RAG processing failed'
    }
  };

  await assert.rejects(
    askAI({
      query: 'Question',
      planType: 'Free',
      userProfile: {}
    }),
    { message: 'RAG processing failed' }
  );
});

test('uses a generic message for a non-string API response error', async () => {
  resetMocks();

  postResponse = {
    data: {
      error: { code: 'PROCESSING_ERROR' }
    }
  };

  await assert.rejects(
    askAI({
      query: 'Question',
      planType: 'Free',
      userProfile: {}
    }),
    { message: 'AI service returned an error' }
  );
});

test('maps an upstream 422 response to a safe validation error', async () => {
  resetMocks();

  postError = {
    message: 'Unprocessable entity',
    response: {
      status: 422,
      data: { detail: 'Invalid payload' }
    }
  };

  await silenceConsoleError(async () => {
    await assert.rejects(
      askAI({
        query: 'Question',
        planType: 'Free',
        userProfile: {}
      }),
      {
        message: 'AI request was rejected as invalid. Please contact support.'
      }
    );
  });
});

test('maps an upstream 503 response to a temporary availability error', async () => {
  resetMocks();

  postError = {
    message: 'Service unavailable',
    response: {
      status: 503,
      data: { detail: 'Service restarting' }
    }
  };

  await silenceConsoleError(async () => {
    await assert.rejects(
      askAI({
        query: 'Question',
        planType: 'Free',
        userProfile: {}
      }),
      {
        message: 'AI service is temporarily unavailable. Please try again in a moment.'
      }
    );
  });
});

test('maps other upstream HTTP failures to a generic error', async () => {
  resetMocks();

  postError = {
    message: 'Internal server error',
    response: {
      status: 500,
      data: { detail: 'Internal error' }
    }
  };

  await silenceConsoleError(async () => {
    await assert.rejects(
      askAI({
        query: 'Question',
        planType: 'Free',
        userProfile: {}
      }),
      { message: 'Failed to get AI response' }
    );
  });
});

test('rethrows network errors without an HTTP response', async () => {
  resetMocks();

  postError = new Error('Network connection failed');

  await assert.rejects(
    askAI({
      query: 'Question',
      planType: 'Free',
      userProfile: {}
    }),
    { message: 'Network connection failed' }
  );
});

// -----------------------------------------------------------------------------
// submitFeedback
// -----------------------------------------------------------------------------

test('submits feedback with the trace ID and score', async () => {
  resetMocks();

  await submitFeedback({
    traceId: 'trace-123',
    score: 1
  });

  const [url, payload, config] = postCalls[0];

  assert.equal(url, 'https://rag.example.test/feedback');
  assert.deepEqual(payload, {
    trace_id: 'trace-123',
    score: 1
  });
  assert.deepEqual(config.headers, {
    'Content-Type': 'application/json'
  });
  assert.equal(config.timeout, 5000);
});

test('includes a feedback comment when supplied', async () => {
  resetMocks();

  await submitFeedback({
    traceId: 'trace-123',
    score: 0,
    comment: 'The answer was not helpful.'
  });

  assert.deepEqual(postCalls[0][1], {
    trace_id: 'trace-123',
    score: 0,
    comment: 'The answer was not helpful.'
  });
});

test('omits an empty feedback comment', async () => {
  resetMocks();

  await submitFeedback({
    traceId: 'trace-123',
    score: 1,
    comment: ''
  });

  assert.equal('comment' in postCalls[0][1], false);
});

test('maps feedback 503 responses to a temporary availability error', async () => {
  resetMocks();

  postError = {
    message: 'Service unavailable',
    response: {
      status: 503,
      data: { detail: 'Feedback service unavailable' }
    }
  };

  await silenceConsoleError(async () => {
    await assert.rejects(
      submitFeedback({
        traceId: 'trace-123',
        score: 1
      }),
      {
        message: 'Feedback is temporarily unavailable. Please try again later.'
      }
    );
  });
});

test('maps other feedback HTTP failures to a generic error', async () => {
  resetMocks();

  postError = {
    message: 'Internal server error',
    response: {
      status: 500,
      data: { detail: 'Internal error' }
    }
  };

  await silenceConsoleError(async () => {
    await assert.rejects(
      submitFeedback({
        traceId: 'trace-123',
        score: 1
      }),
      { message: 'Failed to get AI response' }
    );
  });
});

test('rethrows feedback network errors without an HTTP response', async () => {
  resetMocks();

  postError = new Error('Network connection failed');

  await assert.rejects(
    submitFeedback({
      traceId: 'trace-123',
      score: 1
    }),
    { message: 'Network connection failed' }
  );
});

// -----------------------------------------------------------------------------
// deleteSession
// -----------------------------------------------------------------------------

test('does nothing when the session ID is missing', async () => {
  resetMocks();

  await deleteSession(null);
  await deleteSession(undefined);
  await deleteSession('');

  assert.equal(deleteCalls.length, 0);
});

test('deletes the remote session using the encoded session ID', async () => {
  resetMocks();

  await deleteSession('chat/session 123');

  assert.equal(
    deleteCalls[0][0],
    'https://rag.example.test/session/chat%2Fsession%20123'
  );
  assert.equal(deleteCalls[0][1].timeout, 5000);
});

test('swallows and logs remote session deletion failures', async () => {
  resetMocks();

  deleteError = new Error('Remote session cleanup failed');

  await silenceConsoleError(async () => {
    await assert.doesNotReject(deleteSession('session-123'));
  });

  assert.equal(deleteCalls.length, 1);
});
