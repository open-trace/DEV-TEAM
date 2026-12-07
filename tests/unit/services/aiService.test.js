// Unit tests for the AI service.
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

process.env.AI_API_BASE_URL = 'https://rag.example.test/';
process.env.AI_API_KEY = 'test-api-key';
process.env.AI_TIMEOUT_MS = '15000';
process.env.AI_CONTROL_TIMEOUT_MS = '5000';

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

function resetMocks() {
  postCalls = [];
  deleteCalls = [];
  postResponse = { data: { answer: 'Test answer' } };
  postError = null;
  deleteError = null;
}

function askAIWithContext(params = {}) {
  return aiService.askAI({
    userId: 'user-123',
    sessionId: 'session-123',
    ...params
  });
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
// askAI
// -----------------------------------------------------------------------------

test('sends queries to the correct plan-specific endpoints', async () => {
  resetMocks();

  const planPaths = {
    Free: '/query/free',
    Farmers: '/query/farmers',
    Government: '/query/government',
    Research: '/query/research',
    NGOs: '/query/ngos',
    Agribusinesses: '/query/agribusinesses',
    Integrated: '/query/integrated'
  };

  for (const [planType, path] of Object.entries(planPaths)) {
    await askAIWithContext({
      query: 'How can I improve my farming?',
      planType,
      userProfile: { country: 'Kenya' }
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

  await askAIWithContext({
    query: 'Test question',
    planType: 'Free',
    userProfile: {}
  });

  assert.equal(
    postCalls[0][0],
    'https://rag.example.test/query/free'
  );
});

test('sends the expected payload, API key and request timeout', async () => {
  resetMocks();

  const userProfile = {
    country: 'Kenya',
    plan_type: 'Free',
    category: 'Farmers'
  };

  await askAIWithContext({
    query: 'How do I improve my crops?',
    planType: 'Free',
    userProfile
  });

  const [url, payload, config] = postCalls[0];

  assert.equal(url, 'https://rag.example.test/query/free');

  assert.deepEqual(payload, {
    query: 'How do I improve my crops?',
    user_id: 'user-123',
    session_id: 'session-123',
    user_profile: userProfile,
    include_trace: false
  });

  assert.deepEqual(config.headers, {
    'X-API-Key': 'test-api-key',
    'Content-Type': 'application/json'
  });

  assert.equal(config.timeout, 15000);
});

test('includes the supplied session ID in the request', async () => {
  resetMocks();

  await askAIWithContext({
    query: 'Follow-up question',
    planType: 'Farmers',
    userProfile: {},
    sessionId: 'chat-session-123'
  });

  assert.equal(postCalls[0][1].session_id, 'chat-session-123');
  assert.equal('chat_history' in postCalls[0][1], false);
});

test('includes the supplied user ID and trace option', async () => {
  resetMocks();

  await askAIWithContext({
    query: 'Question',
    planType: 'Government',
    userProfile: {},
    userId: 'government-user-456',
    includeTrace: true
  });

  assert.equal(postCalls[0][1].user_id, 'government-user-456');
  assert.equal(postCalls[0][1].include_trace, true);
});

test('rejects a request without a user ID', async () => {
  resetMocks();

  await assert.rejects(
    aiService.askAI({
      query: 'Question',
      planType: 'Free',
      sessionId: 'session-123'
    }),
    { message: 'askAI requires a userId' }
  );

  assert.equal(postCalls.length, 0);
});

test('rejects a request without a session ID', async () => {
  resetMocks();

  await assert.rejects(
    aiService.askAI({
      query: 'Question',
      planType: 'Free',
      userId: 'user-123'
    }),
    { message: 'askAI requires a sessionId' }
  );

  assert.equal(postCalls.length, 0);
});

test('rejects an unknown subscription plan without making a request', async () => {
  resetMocks();

  await assert.rejects(
    askAIWithContext({
      query: 'Question',
      planType: 'Unknown',
      userProfile: {}
    }),
    { message: 'Unknown subscription plan: Unknown' }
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
      session_found: true,
      langfuse_trace_id: 'trace-789',
      trace: { steps: [] }
    }
  };

  const result = await askAIWithContext({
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
    sessionFound: true,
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

  const result = await askAIWithContext({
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

  const result = await askAIWithContext({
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
    sessionFound: false,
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
    askAIWithContext({
      query: 'Question',
      planType: 'Free',
      userProfile: {}
    }),
    {
      message: "Ask ADZA couldn't answer this question. Please try again."
    }
  );
});

test('uses a safe message for a non-string API response error', async () => {
  resetMocks();

  postResponse = {
    data: {
      error: { code: 'PROCESSING_ERROR' }
    }
  };

  await assert.rejects(
    askAIWithContext({
      query: 'Question',
      planType: 'Free',
      userProfile: {}
    }),
    {
      message: "Ask ADZA couldn't answer this question. Please try again."
    }
  );
});

test('maps upstream 401 and 403 responses to an availability error', async (t) => {
  for (const status of [401, 403]) {
    await t.test(`HTTP ${status}`, async () => {
      resetMocks();

      postError = {
        message: 'Authentication failure',
        response: {
          status,
          data: { detail: 'Upstream authentication failed' }
        }
      };

      await silenceConsoleError(async () => {
        await assert.rejects(
          askAIWithContext({
            query: 'Question',
            planType: 'Free',
            userProfile: {}
          }),
          {
            message: 'Ask ADZA is temporarily unavailable. Please try again later.'
          }
        );
      });
    });
  }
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
      askAIWithContext({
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

test('maps an upstream 429 response to a rate-limit error', async () => {
  resetMocks();

  postError = {
    message: 'Too many requests',
    response: {
      status: 429,
      headers: { 'retry-after': '45' },
      data: { detail: 'Rate limited' }
    }
  };

  await silenceConsoleError(async () => {
    await assert.rejects(
      askAIWithContext({
        query: 'Question',
        planType: 'Free',
        userProfile: {}
      }),
      (error) => {
        assert.equal(error.statusCode, 429);
        assert.equal(error.code, 'AI_RATE_LIMITED');
        assert.equal(error.retryAfter, 45);
        return true;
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
      askAIWithContext({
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
      askAIWithContext({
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
    askAIWithContext({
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

test('submits feedback with the trace ID, score and API key', async () => {
  resetMocks();

  await aiService.submitFeedback({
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
    'X-API-Key': 'test-api-key',
    'Content-Type': 'application/json'
  });

  assert.equal(config.timeout, 5000);
});

test('includes a feedback comment when supplied', async () => {
  resetMocks();

  await aiService.submitFeedback({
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

  await aiService.submitFeedback({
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
      aiService.submitFeedback({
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
      aiService.submitFeedback({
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
    aiService.submitFeedback({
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

  await aiService.deleteSession(null);
  await aiService.deleteSession(undefined);
  await aiService.deleteSession('');

  assert.equal(deleteCalls.length, 0);
});

test('deletes the remote session using the encoded session ID', async () => {
  resetMocks();

  await aiService.deleteSession('chat/session 123');

  assert.equal(
    deleteCalls[0][0],
    'https://rag.example.test/session/chat%2Fsession%20123'
  );

  assert.deepEqual(deleteCalls[0][1].headers, {
    'X-API-Key': 'test-api-key'
  });

  assert.equal(deleteCalls[0][1].timeout, 5000);
});

test('swallows remote session deletion failures', async () => {
  resetMocks();

  deleteError = new Error('Remote session cleanup failed');

  await silenceConsoleError(async () => {
    await assert.doesNotReject(
      aiService.deleteSession('session-123')
    );
  });

  assert.equal(deleteCalls.length, 1);
});
