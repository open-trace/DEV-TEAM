const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const chatMethods = [
  'getUserChats',
  'getChatWithMessages',
  'sendMessage',
  'addMessageToExistingChat',
  'submitMessageFeedback',
  'getMessageArtifact',
  'updateChatTitle',
  'archiveChat',
  'unarchiveChat',
  'shareChat',
  'unshareChat',
  'getSharedChat',
  'deleteChat',
];

const subscriptionMethods = [
  'getCurrentSubscription',
  'checkQueryLimit',
  'incrementQueryUsage',
];

const chatCalls = Object.fromEntries(chatMethods.map((name) => [name, []]));
const chatResults = {};
const chatErrors = {};

const subscriptionCalls = Object.fromEntries(
  subscriptionMethods.map((name) => [name, []]),
);
const subscriptionResults = {};
const subscriptionErrors = {};

const chatServiceMock = {
  VALID_PERSPECTIVES: ['Government', 'NGOs', 'Agribusinesses', 'Farmers', 'Research'],
};

for (const name of chatMethods) {
  chatServiceMock[name] = async (...args) => {
    chatCalls[name].push(args);

    if (chatErrors[name]) {
      throw chatErrors[name];
    }

    return chatResults[name];
  };
}

const subscriptionServiceMock = {};

for (const name of subscriptionMethods) {
  subscriptionServiceMock[name] = async (...args) => {
    subscriptionCalls[name].push(args);

    if (subscriptionErrors[name]) {
      throw subscriptionErrors[name];
    }

    return subscriptionResults[name];
  };
}

const originalLoad = Module._load;

Module._load = function (request, parent, isMain) {
  if (parent?.filename?.endsWith('/src/controllers/chatController.js')) {
    if (request === '../services/chatService') return chatServiceMock;
    if (request === '../services/subscriptionService') return subscriptionServiceMock;
  }

  return originalLoad.call(this, request, parent, isMain);
};

const chatController = require('../../../src/controllers/chatController');

Module._load = originalLoad;

const defaultChat = {
  id: 'chat-1',
  title: 'Test chat',
  tokenUsage: { inputTokens: 100, outputTokens: 50 },
};

function resetMocks() {
  for (const name of chatMethods) {
    chatCalls[name] = [];
    chatErrors[name] = null;
    chatResults[name] = null;
  }

  for (const name of subscriptionMethods) {
    subscriptionCalls[name] = [];
    subscriptionErrors[name] = null;
  }

  subscriptionResults.getCurrentSubscription = {
    status: 'active',
    planType: 'Free',
  };

  subscriptionResults.checkQueryLimit = {
    success: true,
    hasQueries: true,
    queriesRemaining: 9,
    usage: { usageCreditsRemaining: 100 },
    message: 'Queries available',
  };

  subscriptionResults.incrementQueryUsage = {
    success: true,
    usage: { usageCreditsRemaining: 90 },
  };

  chatResults.getUserChats = [];
  chatResults.getChatWithMessages = { id: 'chat-1', messages: [] };
  chatResults.sendMessage = { ...defaultChat };
  chatResults.addMessageToExistingChat = { ...defaultChat };
  chatResults.submitMessageFeedback = { id: 'feedback-1', score: 1 };
  chatResults.getMessageArtifact = {
    url: 'https://storage.example.com/report.pdf',
    filename: 'report.pdf',
    expiresInSeconds: 3600,
  };
  chatResults.updateChatTitle = { id: 'chat-1', title: 'Updated title' };
  chatResults.archiveChat = { id: 'chat-1', archived: true };
  chatResults.unarchiveChat = { id: 'chat-1', archived: false };
  chatResults.shareChat = { shareToken: 'share-token-1' };
  chatResults.unshareChat = { id: 'chat-1', shareToken: null };
  chatResults.getSharedChat = { id: 'chat-1', title: 'Shared chat' };
  chatResults.deleteChat = true;
}

test.beforeEach(resetMocks);

function makeResponse() {
  return {
    statusCode: null,
    body: null,
    redirectStatus: null,
    redirectUrl: null,

    status(code) {
      this.statusCode = code;
      return this;
    },

    json(body) {
      this.body = body;
      return this;
    },

    redirect(status, url) {
      this.redirectStatus = status;
      this.redirectUrl = url;
      return this;
    },
  };
}

function makeRequest({
  body = {},
  query = {},
  params = {},
  user = { id: 'user-1' },
} = {}) {
  return { body, query, params, user };
}

async function invoke(handler, request = {}) {
  const req = makeRequest(request);
  const res = makeResponse();

  await handler(req, res);

  return { req, res };
}

async function withMutedConsoleError(callback) {
  const originalError = console.error;
  console.error = () => {};

  try {
    return await callback();
  } finally {
    console.error = originalError;
  }
}

// -----------------------------------------------------------------------------
// getAllChats
// -----------------------------------------------------------------------------

test('getAllChats returns the authenticated user chats', async () => {
  const chats = [{ id: 'chat-1' }, { id: 'chat-2' }];
  chatResults.getUserChats = chats;

  const { res } = await invoke(chatController.getAllChats);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, chats);
  assert.deepEqual(chatCalls.getUserChats, [['user-1', true]]);
});

test('getAllChats excludes archived chats when includeArchived is false', async () => {
  await invoke(chatController.getAllChats, {
    query: { includeArchived: 'false' },
  });

  assert.deepEqual(chatCalls.getUserChats, [['user-1', false]]);
});

test('getAllChats includes archived chats for other query values', async () => {
  for (const value of ['true', '', '0', 'False']) {
    resetMocks();

    await invoke(chatController.getAllChats, {
      query: { includeArchived: value },
    });

    assert.deepEqual(chatCalls.getUserChats, [['user-1', true]]);
  }
});

test('getAllChats returns 500 when the service throws', async () => {
  chatErrors.getUserChats = new Error('Database unavailable');

  const { res } = await withMutedConsoleError(() =>
    invoke(chatController.getAllChats),
  );

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: 'Failed to retrieve chats' });
});

// -----------------------------------------------------------------------------
// getChatById
// -----------------------------------------------------------------------------

test('getChatById returns the requested chat', async () => {
  const chat = { id: 'chat-2', messages: [{ id: 'message-1' }] };
  chatResults.getChatWithMessages = chat;

  const { res } = await invoke(chatController.getChatById, {
    params: { id: 'chat-2' },
  });

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, chat);
  assert.deepEqual(chatCalls.getChatWithMessages, [['chat-2', 'user-1']]);
});

test('getChatById returns 404 when the chat does not exist', async () => {
  chatResults.getChatWithMessages = null;

  const { res } = await invoke(chatController.getChatById, {
    params: { id: 'missing-chat' },
  });

  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.body, { error: 'Chat not found' });
});

test('getChatById returns 500 when the service throws', async () => {
  chatErrors.getChatWithMessages = new Error('Database unavailable');

  const { res } = await withMutedConsoleError(() =>
    invoke(chatController.getChatById, {
      params: { id: 'chat-1' },
    }),
  );

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: 'Failed to retrieve chat' });
});

// -----------------------------------------------------------------------------
// sendChat
// -----------------------------------------------------------------------------

test('sendChat rejects a missing message', async () => {
  const { res } = await invoke(chatController.sendChat);

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, { error: 'Message is required' });
  assert.equal(subscriptionCalls.getCurrentSubscription.length, 0);
});

test('sendChat rejects an empty or whitespace-only message', async () => {
  for (const message of ['', '   ', '\n\t']) {
    resetMocks();

    const { res } = await invoke(chatController.sendChat, {
      body: { message },
    });

    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.body, { error: 'Message is required' });
  }
});

test('sendChat rejects a missing subscription', async () => {
  subscriptionResults.getCurrentSubscription = null;

  const { res } = await invoke(chatController.sendChat, {
    body: { message: 'Hello' },
  });

  assert.equal(res.statusCode, 402);
  assert.deepEqual(res.body, {
    error: 'Subscription not active. Please complete payment to access chat.',
  });
  assert.equal(subscriptionCalls.checkQueryLimit.length, 0);
});

test('sendChat rejects a subscription that is neither active nor past_due', async () => {
  subscriptionResults.getCurrentSubscription = {
    status: 'cancelled',
    planType: 'Free',
  };

  const { res } = await invoke(chatController.sendChat, {
    body: { message: 'Hello' },
  });

  assert.equal(res.statusCode, 402);
  assert.equal(subscriptionCalls.checkQueryLimit.length, 0);
});

test('sendChat allows an active subscription', async () => {
  const { res } = await invoke(chatController.sendChat, {
    body: { message: 'Hello' },
  });

  assert.equal(res.statusCode, 201);
  assert.equal(chatCalls.sendMessage.length, 1);
});

test('sendChat allows a past_due subscription', async () => {
  subscriptionResults.getCurrentSubscription.status = 'past_due';

  const { res } = await invoke(chatController.sendChat, {
    body: { message: 'Hello' },
  });

  assert.equal(res.statusCode, 201);
});

test('sendChat checks query limits before calling the chat service', async () => {
  const { res } = await invoke(chatController.sendChat, {
    body: { message: 'Hello' },
  });

  assert.equal(res.statusCode, 201);
  assert.deepEqual(subscriptionCalls.checkQueryLimit, [['user-1']]);
  assert.deepEqual(chatCalls.sendMessage, [['user-1', 'Hello', undefined]]);
});

test('sendChat rejects users who have exhausted their query limit', async () => {
  subscriptionResults.checkQueryLimit = {
    success: false,
    hasQueries: false,
    queriesRemaining: 0,
    usage: { usageCreditsRemaining: 0 },
    message: 'Monthly usage limit reached.',
  };

  const { res } = await invoke(chatController.sendChat, {
    body: { message: 'Hello' },
  });

  assert.equal(res.statusCode, 429);
  assert.deepEqual(res.body, {
    error: 'Monthly usage limit reached.',
    queriesRemaining: 0,
    usage: { usageCreditsRemaining: 0 },
  });
  assert.equal(chatCalls.sendMessage.length, 0);
  assert.equal(subscriptionCalls.incrementQueryUsage.length, 0);
});

test('sendChat allows an Integrated plan to select a valid perspective', async () => {
  subscriptionResults.getCurrentSubscription.planType = 'Integrated';

  const { res } = await invoke(chatController.sendChat, {
    body: { message: 'Hello', perspective: 'Government' },
  });

  assert.equal(res.statusCode, 201);
  assert.deepEqual(chatCalls.sendMessage, [
    ['user-1', 'Hello', 'Government'],
  ]);
});

test('sendChat allows a Free plan to select a valid perspective', async () => {
  const { res } = await invoke(chatController.sendChat, {
    body: { message: 'Hello', perspective: 'Farmers' },
  });

  assert.equal(res.statusCode, 201);
  assert.deepEqual(chatCalls.sendMessage, [
    ['user-1', 'Hello', 'Farmers'],
  ]);
});

test('sendChat rejects an invalid perspective', async () => {
  const { res } = await invoke(chatController.sendChat, {
    body: { message: 'Hello', perspective: 'Unknown' },
  });

  assert.equal(res.statusCode, 400);
  assert.equal(chatCalls.sendMessage.length, 0);
});

test('sendChat restricts a category plan to its own perspective', async () => {
  subscriptionResults.getCurrentSubscription.planType = 'Farmers';

  const { res } = await invoke(chatController.sendChat, {
    body: { message: 'Hello', perspective: 'Government' },
  });

  assert.equal(res.statusCode, 403);
  assert.deepEqual(res.body, {
    error: 'Your Farmers plan only includes access to the Farmers perspective. Upgrade to Integrated to access other perspectives.',
  });
  assert.equal(chatCalls.sendMessage.length, 0);
});

test('sendChat allows a category plan to use its matching perspective', async () => {
  subscriptionResults.getCurrentSubscription.planType = 'Farmers';

  const { res } = await invoke(chatController.sendChat, {
    body: { message: 'Hello', perspective: 'Farmers' },
  });

  assert.equal(res.statusCode, 201);
});

test('sendChat does not require a perspective', async () => {
  const { res } = await invoke(chatController.sendChat, {
    body: { message: 'Hello' },
  });

  assert.equal(res.statusCode, 201);
  assert.deepEqual(chatCalls.sendMessage, [['user-1', 'Hello', undefined]]);
});

test('sendChat increments usage after successful message processing', async () => {
  const chat = {
    id: 'chat-5',
    response: 'AI response',
    tokenUsage: { inputTokens: 30, outputTokens: 20 },
  };
  chatResults.sendMessage = chat;

  const { res } = await invoke(chatController.sendChat, {
    body: { message: 'Hello' },
  });

  assert.equal(res.statusCode, 201);
  assert.deepEqual(subscriptionCalls.incrementQueryUsage, [
    ['user-1', chat.tokenUsage, 'chat-5'],
  ]);
  assert.deepEqual(res.body, {
    id: 'chat-5',
    response: 'AI response',
    usage: { usageCreditsRemaining: 90 },
  });
  assert.equal(Object.hasOwn(res.body, 'tokenUsage'), false);
});

test('sendChat does not increment usage when chat processing fails', async () => {
  chatErrors.sendMessage = new Error('AI service unavailable');

  const { res } = await withMutedConsoleError(() =>
    invoke(chatController.sendChat, {
      body: { message: 'Hello' },
    }),
  );

  assert.equal(res.statusCode, 500);
  assert.equal(subscriptionCalls.incrementQueryUsage.length, 0);
});

test('sendChat returns 402 when a service error mentions subscription', async () => {
  chatErrors.sendMessage = new Error('Subscription credits are unavailable');

  const { res } = await invoke(chatController.sendChat, {
    body: { message: 'Hello' },
  });

  assert.equal(res.statusCode, 402);
  assert.deepEqual(res.body, {
    error: 'Subscription credits are unavailable',
  });
});

test('sendChat returns 500 when subscription lookup throws unexpectedly', async () => {
  subscriptionErrors.getCurrentSubscription = new Error('Database unavailable');

  const { res } = await withMutedConsoleError(() =>
    invoke(chatController.sendChat, {
      body: { message: 'Hello' },
    }),
  );

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: 'Failed to send message' });
});

// -----------------------------------------------------------------------------
// addMessageToChat
// -----------------------------------------------------------------------------

test('addMessageToChat rejects a missing message', async () => {
  const { res } = await invoke(chatController.addMessageToChat, {
    params: { id: 'chat-1' },
  });

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, { error: 'Message is required' });
});

test('addMessageToChat rejects whitespace-only messages', async () => {
  const { res } = await invoke(chatController.addMessageToChat, {
    params: { id: 'chat-1' },
    body: { message: '   ' },
  });

  assert.equal(res.statusCode, 400);
});

test('addMessageToChat rejects an inactive subscription', async () => {
  subscriptionResults.getCurrentSubscription.status = 'cancelled';

  const { res } = await invoke(chatController.addMessageToChat, {
    params: { id: 'chat-1' },
    body: { message: 'Hello' },
  });

  assert.equal(res.statusCode, 402);
  assert.equal(subscriptionCalls.checkQueryLimit.length, 0);
});

test('addMessageToChat validates perspective before checking query limits', async () => {
  subscriptionResults.getCurrentSubscription.planType = 'Farmers';

  const { res } = await invoke(chatController.addMessageToChat, {
    params: { id: 'chat-1' },
    body: { message: 'Hello', perspective: 'Government' },
  });

  assert.equal(res.statusCode, 403);
  assert.equal(subscriptionCalls.checkQueryLimit.length, 0);
});

test('addMessageToChat rejects users who have exhausted their query limit', async () => {
  subscriptionResults.checkQueryLimit.hasQueries = false;
  subscriptionResults.checkQueryLimit.message = 'Limit reached';

  const { res } = await invoke(chatController.addMessageToChat, {
    params: { id: 'chat-1' },
    body: { message: 'Hello' },
  });

  assert.equal(res.statusCode, 429);
  assert.equal(chatCalls.addMessageToExistingChat.length, 0);
  assert.equal(subscriptionCalls.incrementQueryUsage.length, 0);
});

test('addMessageToChat passes chat ID, user ID, message and perspective to the service', async () => {
  const { res } = await invoke(chatController.addMessageToChat, {
    params: { id: 'chat-7' },
    body: { message: 'Follow-up', perspective: 'NGOs' },
  });

  assert.equal(res.statusCode, 200);
  assert.deepEqual(chatCalls.addMessageToExistingChat, [
    ['chat-7', 'user-1', 'Follow-up', 'NGOs'],
  ]);
});

test('addMessageToChat returns 404 when the chat does not exist', async () => {
  chatResults.addMessageToExistingChat = null;

  const { res } = await invoke(chatController.addMessageToChat, {
    params: { id: 'missing-chat' },
    body: { message: 'Hello' },
  });

  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.body, { error: 'Chat not found' });
  assert.equal(subscriptionCalls.incrementQueryUsage.length, 0);
});

test('addMessageToChat increments usage after successful processing and omits tokenUsage', async () => {
  const updatedChat = {
    id: 'chat-7',
    response: 'Follow-up response',
    tokenUsage: { inputTokens: 15, outputTokens: 25 },
  };
  chatResults.addMessageToExistingChat = updatedChat;

  const { res } = await invoke(chatController.addMessageToChat, {
    params: { id: 'chat-7' },
    body: { message: 'Follow-up' },
  });

  assert.equal(res.statusCode, 200);
  assert.deepEqual(subscriptionCalls.incrementQueryUsage, [
    ['user-1', updatedChat.tokenUsage, 'chat-7'],
  ]);
  assert.deepEqual(res.body, {
    id: 'chat-7',
    response: 'Follow-up response',
    usage: { usageCreditsRemaining: 90 },
  });
  assert.equal(Object.hasOwn(res.body, 'tokenUsage'), false);
});

test('addMessageToChat returns 402 when a service error mentions subscription', async () => {
  chatErrors.addMessageToExistingChat = new Error('Subscription unavailable');

  const { res } = await invoke(chatController.addMessageToChat, {
    params: { id: 'chat-1' },
    body: { message: 'Hello' },
  });

  assert.equal(res.statusCode, 402);
  assert.deepEqual(res.body, { error: 'Subscription unavailable' });
});

test('addMessageToChat returns 500 for an unexpected service error', async () => {
  chatErrors.addMessageToExistingChat = new Error('Unexpected failure');

  const { res } = await withMutedConsoleError(() =>
    invoke(chatController.addMessageToChat, {
      params: { id: 'chat-1' },
      body: { message: 'Hello' },
    }),
  );

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: 'Failed to add message' });
});

// -----------------------------------------------------------------------------
// submitMessageFeedback
// -----------------------------------------------------------------------------

test('submitMessageFeedback accepts a thumbs-up score', async () => {
  const { res } = await invoke(chatController.submitMessageFeedback, {
    params: { messageId: 'message-1' },
    body: { score: 1 },
  });

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    message: 'Feedback recorded',
    feedback: { id: 'feedback-1', score: 1 },
  });
  assert.deepEqual(chatCalls.submitMessageFeedback, [
    ['message-1', 'user-1', 1, null],
  ]);
});

test('submitMessageFeedback accepts a thumbs-down score', async () => {
  const { res } = await invoke(chatController.submitMessageFeedback, {
    params: { messageId: 'message-1' },
    body: { score: 0 },
  });

  assert.equal(res.statusCode, 200);
  assert.equal(chatCalls.submitMessageFeedback[0][2], 0);
});

test('submitMessageFeedback rejects invalid scores', async () => {
  for (const score of [undefined, -1, 2, '1', '0', null, true]) {
    resetMocks();

    const { res } = await invoke(chatController.submitMessageFeedback, {
      params: { messageId: 'message-1' },
      body: { score },
    });

    assert.equal(res.statusCode, 400);
    assert.equal(chatCalls.submitMessageFeedback.length, 0);
  }
});

test('submitMessageFeedback trims comments before calling the service', async () => {
  await invoke(chatController.submitMessageFeedback, {
    params: { messageId: 'message-1' },
    body: { score: 1, comment: '  Helpful answer  ' },
  });

  assert.deepEqual(chatCalls.submitMessageFeedback, [
    ['message-1', 'user-1', 1, 'Helpful answer'],
  ]);
});

test('submitMessageFeedback converts an empty comment to null', async () => {
  await invoke(chatController.submitMessageFeedback, {
    params: { messageId: 'message-1' },
    body: { score: 0, comment: '   ' },
  });

  assert.equal(chatCalls.submitMessageFeedback[0][3], null);
});

test('submitMessageFeedback allows a null comment', async () => {
  await invoke(chatController.submitMessageFeedback, {
    params: { messageId: 'message-1' },
    body: { score: 1, comment: null },
  });

  assert.equal(chatCalls.submitMessageFeedback[0][3], null);
});

test('submitMessageFeedback rejects a non-string comment', async () => {
  const { res } = await invoke(chatController.submitMessageFeedback, {
    params: { messageId: 'message-1' },
    body: { score: 1, comment: 123 },
  });

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, { error: 'Comment must be text' });
});

test('submitMessageFeedback rejects comments longer than 500 characters', async () => {
  const { res } = await invoke(chatController.submitMessageFeedback, {
    params: { messageId: 'message-1' },
    body: { score: 1, comment: 'a'.repeat(501) },
  });

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    error: 'Comment must be 500 characters or less',
  });
});

test('submitMessageFeedback accepts a comment of exactly 500 characters', async () => {
  const comment = 'a'.repeat(500);

  const { res } = await invoke(chatController.submitMessageFeedback, {
    params: { messageId: 'message-1' },
    body: { score: 1, comment },
  });

  assert.equal(res.statusCode, 200);
  assert.equal(chatCalls.submitMessageFeedback[0][3], comment);
});

test('submitMessageFeedback returns 404 when the message does not exist', async () => {
  chatResults.submitMessageFeedback = null;

  const { res } = await invoke(chatController.submitMessageFeedback, {
    params: { messageId: 'missing-message' },
    body: { score: 1 },
  });

  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.body, { error: 'Message not found' });
});

test('submitMessageFeedback returns 400 for feedback on non-AI answers', async () => {
  chatErrors.submitMessageFeedback = new Error(
    'Feedback can only be given on AI answers',
  );

  const { res } = await invoke(chatController.submitMessageFeedback, {
    params: { messageId: 'message-1' },
    body: { score: 1 },
  });

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    error: 'Feedback can only be given on AI answers',
  });
});

test('submitMessageFeedback returns 400 when an answer cannot be rated', async () => {
  chatErrors.submitMessageFeedback = new Error('This answer cannot be rated');

  const { res } = await invoke(chatController.submitMessageFeedback, {
    params: { messageId: 'message-1' },
    body: { score: 1 },
  });

  assert.equal(res.statusCode, 400);
});

test('submitMessageFeedback returns 503 for a temporarily unavailable feedback service', async () => {
  const error = new Error('Feedback service temporarily unavailable');
  error.statusCode = 503;
  error.code = 'FEEDBACK_UNAVAILABLE';
  chatErrors.submitMessageFeedback = error;

  const { res } = await invoke(chatController.submitMessageFeedback, {
    params: { messageId: 'message-1' },
    body: { score: 1 },
  });

  assert.equal(res.statusCode, 503);
  assert.deepEqual(res.body, {
    error: 'Feedback service temporarily unavailable',
    code: 'FEEDBACK_UNAVAILABLE',
  });
});

test('submitMessageFeedback returns 500 for an unexpected error', async () => {
  chatErrors.submitMessageFeedback = new Error('Unexpected failure');

  const { res } = await withMutedConsoleError(() =>
    invoke(chatController.submitMessageFeedback, {
      params: { messageId: 'message-1' },
      body: { score: 1 },
    }),
  );

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: 'Failed to record feedback' });
});

// -----------------------------------------------------------------------------
// downloadMessageArtifact
// -----------------------------------------------------------------------------

test('downloadMessageArtifact returns the fresh artifact URL as JSON', async () => {
  const { res } = await invoke(chatController.downloadMessageArtifact, {
    params: { messageId: 'message-1', artifactId: 'artifact-1' },
  });

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    url: 'https://storage.example.com/report.pdf',
    filename: 'report.pdf',
    expiresInSeconds: 3600,
  });
  assert.equal(res.redirectStatus, null);
  assert.deepEqual(chatCalls.getMessageArtifact, [
    ['message-1', 'artifact-1', 'user-1'],
  ]);
});

test('downloadMessageArtifact returns 404 when the artifact does not exist', async () => {
  chatResults.getMessageArtifact = null;

  const { res } = await invoke(chatController.downloadMessageArtifact, {
    params: { messageId: 'message-1', artifactId: 'missing-artifact' },
  });

  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.body, { error: 'Artifact not found' });
});

test('downloadMessageArtifact returns 410 when the download has expired', async () => {
  chatResults.getMessageArtifact = { expired: true };

  const { res } = await invoke(chatController.downloadMessageArtifact, {
    params: { messageId: 'message-1', artifactId: 'artifact-1' },
  });

  assert.equal(res.statusCode, 410);
  assert.deepEqual(res.body, {
    error: 'This download has expired. Ask for the export again to get a new copy.',
  });
  assert.equal(res.redirectUrl, null);
});

test('downloadMessageArtifact returns 500 when the service throws', async () => {
  chatErrors.getMessageArtifact = new Error('Storage unavailable');

  const { res } = await withMutedConsoleError(() =>
    invoke(chatController.downloadMessageArtifact, {
      params: { messageId: 'message-1', artifactId: 'artifact-1' },
    }),
  );

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: 'Failed to download artifact' });
});

// -----------------------------------------------------------------------------
// updateChatTitle
// -----------------------------------------------------------------------------

test('updateChatTitle rejects a missing title', async () => {
  const { res } = await invoke(chatController.updateChatTitle, {
    params: { id: 'chat-1' },
  });

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, { error: 'Title is required' });
});

test('updateChatTitle rejects an empty or whitespace-only title', async () => {
  for (const title of ['', '   ', '\n\t']) {
    resetMocks();

    const { res } = await invoke(chatController.updateChatTitle, {
      params: { id: 'chat-1' },
      body: { title },
    });

    assert.equal(res.statusCode, 400);
  }
});

test('updateChatTitle rejects titles longer than 100 characters after trimming', async () => {
  const { res } = await invoke(chatController.updateChatTitle, {
    params: { id: 'chat-1' },
    body: { title: `${'a'.repeat(101)}` },
  });

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    error: 'Title must be 100 characters or less',
  });
});

test('updateChatTitle accepts a title of exactly 100 characters', async () => {
  const title = 'a'.repeat(100);

  const { res } = await invoke(chatController.updateChatTitle, {
    params: { id: 'chat-1' },
    body: { title },
  });

  assert.equal(res.statusCode, 200);
  assert.deepEqual(chatCalls.updateChatTitle, [
    ['chat-1', 'user-1', title],
  ]);
});

test('updateChatTitle trims the title before updating it', async () => {
  await invoke(chatController.updateChatTitle, {
    params: { id: 'chat-1' },
    body: { title: '  Revised title  ' },
  });

  assert.deepEqual(chatCalls.updateChatTitle, [
    ['chat-1', 'user-1', 'Revised title'],
  ]);
});

test('updateChatTitle returns 404 when the chat does not exist', async () => {
  chatResults.updateChatTitle = null;

  const { res } = await invoke(chatController.updateChatTitle, {
    params: { id: 'missing-chat' },
    body: { title: 'New title' },
  });

  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.body, { error: 'Chat not found' });
});

test('updateChatTitle returns 500 when the service throws', async () => {
  chatErrors.updateChatTitle = new Error('Database unavailable');

  const { res } = await withMutedConsoleError(() =>
    invoke(chatController.updateChatTitle, {
      params: { id: 'chat-1' },
      body: { title: 'New title' },
    }),
  );

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: 'Failed to update chat title' });
});

// -----------------------------------------------------------------------------
// archiveChat and unarchiveChat
// -----------------------------------------------------------------------------

test('archiveChat returns the archived chat', async () => {
  const { res } = await invoke(chatController.archiveChat, {
    params: { id: 'chat-1' },
  });

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    message: 'Chat archived successfully',
    chat: { id: 'chat-1', archived: true },
  });
  assert.deepEqual(chatCalls.archiveChat, [['chat-1', 'user-1']]);
});

test('archiveChat returns 404 for a missing or unauthorized chat', async () => {
  chatErrors.archiveChat = new Error('Chat not found or unauthorized');

  const { res } = await invoke(chatController.archiveChat, {
    params: { id: 'chat-1' },
  });

  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.body, { error: 'Chat not found' });
});

test('archiveChat returns 500 for an unexpected error', async () => {
  chatErrors.archiveChat = new Error('Database unavailable');

  const { res } = await withMutedConsoleError(() =>
    invoke(chatController.archiveChat, {
      params: { id: 'chat-1' },
    }),
  );

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: 'Failed to archive chat' });
});

test('unarchiveChat returns the unarchived chat', async () => {
  const { res } = await invoke(chatController.unarchiveChat, {
    params: { id: 'chat-1' },
  });

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    message: 'Chat unarchived successfully',
    chat: { id: 'chat-1', archived: false },
  });
  assert.deepEqual(chatCalls.unarchiveChat, [['chat-1', 'user-1']]);
});

test('unarchiveChat returns 404 for a missing or unauthorized chat', async () => {
  chatErrors.unarchiveChat = new Error('Chat not found or unauthorized');

  const { res } = await invoke(chatController.unarchiveChat, {
    params: { id: 'chat-1' },
  });

  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.body, { error: 'Chat not found' });
});

test('unarchiveChat returns 500 for an unexpected error', async () => {
  chatErrors.unarchiveChat = new Error('Database unavailable');

  const { res } = await withMutedConsoleError(() =>
    invoke(chatController.unarchiveChat, {
      params: { id: 'chat-1' },
    }),
  );

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: 'Failed to unarchive chat' });
});

// -----------------------------------------------------------------------------
// shareChat, unshareChat and getSharedChat
// -----------------------------------------------------------------------------

test('shareChat returns a share token and default share link', async () => {
  const originalBaseUrl = process.env.APP_BASE_URL;
  delete process.env.APP_BASE_URL;

  try {
    const { res } = await invoke(chatController.shareChat, {
      params: { id: 'chat-1' },
    });

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, {
      message: 'Chat shared successfully',
      shareToken: 'share-token-1',
      shareLink: 'http://localhost:5000/api/chats/share/share-token-1',
    });
    assert.deepEqual(chatCalls.shareChat, [['chat-1', 'user-1']]);
  } finally {
    if (originalBaseUrl === undefined) {
      delete process.env.APP_BASE_URL;
    } else {
      process.env.APP_BASE_URL = originalBaseUrl;
    }
  }
});

test('shareChat uses APP_BASE_URL when configured', async () => {
  const originalBaseUrl = process.env.APP_BASE_URL;
  process.env.APP_BASE_URL = 'https://app.example.com';

  try {
    const { res } = await invoke(chatController.shareChat, {
      params: { id: 'chat-1' },
    });

    assert.equal(
      res.body.shareLink,
      'https://app.example.com/api/chats/share/share-token-1',
    );
  } finally {
    if (originalBaseUrl === undefined) {
      delete process.env.APP_BASE_URL;
    } else {
      process.env.APP_BASE_URL = originalBaseUrl;
    }
  }
});

test('shareChat returns 404 for a missing or unauthorized chat', async () => {
  chatErrors.shareChat = new Error('Chat not found or unauthorized');

  const { res } = await invoke(chatController.shareChat, {
    params: { id: 'chat-1' },
  });

  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.body, { error: 'Chat not found' });
});

test('shareChat returns 500 for an unexpected error', async () => {
  chatErrors.shareChat = new Error('Database unavailable');

  const { res } = await withMutedConsoleError(() =>
    invoke(chatController.shareChat, {
      params: { id: 'chat-1' },
    }),
  );

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: 'Failed to share chat' });
});

test('unshareChat returns the updated chat', async () => {
  const { res } = await invoke(chatController.unshareChat, {
    params: { id: 'chat-1' },
  });

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    message: 'Chat unshared successfully',
    chat: { id: 'chat-1', shareToken: null },
  });
  assert.deepEqual(chatCalls.unshareChat, [['chat-1', 'user-1']]);
});

test('unshareChat returns 404 for a missing or unauthorized chat', async () => {
  chatErrors.unshareChat = new Error('Chat not found or unauthorized');

  const { res } = await invoke(chatController.unshareChat, {
    params: { id: 'chat-1' },
  });

  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.body, { error: 'Chat not found' });
});

test('unshareChat returns 500 for an unexpected error', async () => {
  chatErrors.unshareChat = new Error('Database unavailable');

  const { res } = await withMutedConsoleError(() =>
    invoke(chatController.unshareChat, {
      params: { id: 'chat-1' },
    }),
  );

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: 'Failed to unshare chat' });
});

test('getSharedChat returns a shared chat without requiring a user object', async () => {
  const chat = { id: 'chat-1', title: 'Public chat' };
  chatResults.getSharedChat = chat;

  const { res } = await invoke(chatController.getSharedChat, {
    params: { shareToken: 'public-token' },
    user: undefined,
  });

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, chat);
  assert.deepEqual(chatCalls.getSharedChat, [['public-token']]);
});

test('getSharedChat returns 404 when the share token is invalid or revoked', async () => {
  chatErrors.getSharedChat = new Error(
    'Shared chat not found or no longer shared',
  );

  const { res } = await invoke(chatController.getSharedChat, {
    params: { shareToken: 'invalid-token' },
  });

  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.body, {
    error: 'Shared chat not found or no longer shared',
  });
});

test('getSharedChat returns 500 for an unexpected error', async () => {
  chatErrors.getSharedChat = new Error('Database unavailable');

  const { res } = await withMutedConsoleError(() =>
    invoke(chatController.getSharedChat, {
      params: { shareToken: 'public-token' },
    }),
  );

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: 'Failed to retrieve shared chat' });
});

// -----------------------------------------------------------------------------
// deleteChat
// -----------------------------------------------------------------------------

test('deleteChat deletes the requested chat', async () => {
  const { res } = await invoke(chatController.deleteChat, {
    params: { id: 'chat-1' },
  });

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { message: 'Chat deleted successfully' });
  assert.deepEqual(chatCalls.deleteChat, [['chat-1', 'user-1']]);
});

test('deleteChat returns 404 when the chat does not exist', async () => {
  chatResults.deleteChat = false;

  const { res } = await invoke(chatController.deleteChat, {
    params: { id: 'missing-chat' },
  });

  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.body, { error: 'Chat not found' });
});

test('deleteChat returns 500 when the service throws', async () => {
  chatErrors.deleteChat = new Error('Database unavailable');

  const { res } = await withMutedConsoleError(() =>
    invoke(chatController.deleteChat, {
      params: { id: 'chat-1' },
    }),
  );

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: 'Failed to delete chat' });
});
