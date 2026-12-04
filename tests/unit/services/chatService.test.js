const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const prismaMock = {
  chat: {
    findMany: async () => [],
    findFirst: async () => null,
    findUnique: async () => null,
    create: async () => ({}),
    update: async () => ({}),
    delete: async () => ({})
  },
  user: {
    findUnique: async () => null
  },
  message: {
    create: async () => ({}),
    findFirst: async () => null,
    findMany: async () => [],
    update: async () => ({})
  }
};

const aiHandlers = {
  askAI: async () => ({}),
  deleteSession: async () => {},
  isSessionLikelyExpired: () => false,
  submitFeedback: async () => {}
};

const aiMock = {
  askAI: (...args) => aiHandlers.askAI(...args),
  deleteSession: (...args) => aiHandlers.deleteSession(...args),
  isSessionLikelyExpired: (...args) => aiHandlers.isSessionLikelyExpired(...args),
  submitFeedback: (...args) => aiHandlers.submitFeedback(...args)
};

const subscriptionMock = {
  isSubscriptionActive: async () => true,
  getCurrentSubscription: async () => null
};

const originalLoad = Module._load;

Module._load = function (request, parent, isMain) {
  if (parent && parent.filename && parent.filename.endsWith('/src/services/chatService.js')) {
    if (request === '../utils/prismaClient') return prismaMock;
    if (request === './aiService') return aiMock;
    if (request === './subscriptionService') return subscriptionMock;
  }

  return originalLoad.call(this, request, parent, isMain);
};

const chatService = require('../../../src/services/chatService');
Module._load = originalLoad;

function resetMocks() {
  prismaMock.chat.findMany = async () => [];
  prismaMock.chat.findFirst = async () => null;
  prismaMock.chat.findUnique = async () => null;
  prismaMock.chat.create = async () => ({});
  prismaMock.chat.update = async () => ({});
  prismaMock.chat.delete = async () => ({});

  prismaMock.user.findUnique = async () => null;
  prismaMock.message.create = async () => ({});
  prismaMock.message.findFirst = async () => null;
  prismaMock.message.findMany = async () => [];
  prismaMock.message.update = async () => ({});

  aiHandlers.askAI = async () => ({});
  aiHandlers.deleteSession = async () => {};
  aiHandlers.isSessionLikelyExpired = () => false;
  aiHandlers.submitFeedback = async () => {};

  subscriptionMock.isSubscriptionActive = async () => true;
  subscriptionMock.getCurrentSubscription = async () => null;
}

test.beforeEach(resetMocks);

test('getUserChats returns chats belonging to the requested user', async () => {
  const chats = [
    { id: 'chat-1', title: 'First chat', archived: false },
    { id: 'chat-2', title: 'Second chat', archived: true }
  ];

  let receivedArgs;

  prismaMock.chat.findMany = async (args) => {
    receivedArgs = args;
    return chats;
  };

  const result = await chatService.getUserChats('user-1');

  assert.deepEqual(result, chats);
  assert.deepEqual(receivedArgs.where, { userId: 'user-1' });
  assert.deepEqual(receivedArgs.orderBy, { createdAt: 'desc' });
});

test('getUserChats excludes archived chats when requested', async () => {
  let receivedArgs;

  prismaMock.chat.findMany = async (args) => {
    receivedArgs = args;
    return [];
  };

  const result = await chatService.getUserChats('user-1', false);

  assert.deepEqual(result, []);
  assert.deepEqual(receivedArgs.where, {
    userId: 'user-1',
    archived: false
  });
});

test('getChatWithMessages returns null when the chat does not exist for the user', async () => {
  prismaMock.chat.findFirst = async () => null;

  const result = await chatService.getChatWithMessages('chat-1', 'user-1');

  assert.equal(result, null);
});

test('getChatWithMessages checks chat ownership', async () => {
  let receivedArgs;

  prismaMock.chat.findFirst = async (args) => {
    receivedArgs = args;
    return null;
  };

  await chatService.getChatWithMessages('chat-1', 'user-1');

  assert.deepEqual(receivedArgs.where, {
    id: 'chat-1',
    userId: 'user-1'
  });
});

test('getChatWithMessages returns messages in chronological order', async () => {
  const chat = {
    id: 'chat-1',
    userId: 'user-1',
    messages: [
      { id: 'message-1', role: 'user', content: 'Hello' },
      { id: 'message-2', role: 'assistant', content: 'Hi there' }
    ]
  };

  prismaMock.chat.findFirst = async () => chat;

  const result = await chatService.getChatWithMessages('chat-1', 'user-1');

  assert.deepEqual(result, chat);
});

test('getChatWithMessages removes signed artifact URLs from returned messages', async () => {
  const chat = {
    id: 'chat-1',
    userId: 'user-1',
    messages: [
      {
        id: 'message-1',
        role: 'assistant',
        content: 'Here is the document',
        metadata: {
          artifacts: [
            {
              id: 'artifact-1',
              name: 'report.pdf',
              url: 'https://private.example.com/signed-download'
            }
          ]
        }
      }
    ]
  };

  prismaMock.chat.findFirst = async () => chat;

  const result = await chatService.getChatWithMessages('chat-1', 'user-1');

  assert.equal(
    result.messages[0].metadata.artifacts[0].url,
    undefined
  );
  assert.equal(
    result.messages[0].metadata.artifacts[0].id,
    'artifact-1'
  );
  assert.equal(
    result.messages[0].metadata.artifacts[0].name,
    'report.pdf'
  );

  // The database result itself must not be mutated.
  assert.equal(
    chat.messages[0].metadata.artifacts[0].url,
    'https://private.example.com/signed-download'
  );
});

test('getSharedChat throws when the share token does not exist', async () => {
  prismaMock.chat.findUnique = async () => null;

  await assert.rejects(
    chatService.getSharedChat('invalid-token'),
    { message: 'Shared chat not found or no longer shared' }
  );
});

test('getSharedChat throws when the chat is no longer shared', async () => {
  prismaMock.chat.findUnique = async () => ({
    id: 'chat-1',
    isShared: false,
    messages: []
  });

  await assert.rejects(
    chatService.getSharedChat('share-token'),
    { message: 'Shared chat not found or no longer shared' }
  );
});

test('getSharedChat looks up a chat using its share token', async () => {
  let receivedArgs;

  prismaMock.chat.findUnique = async (args) => {
    receivedArgs = args;
    return {
      id: 'chat-1',
      isShared: true,
      messages: []
    };
  };

  await chatService.getSharedChat('share-token');

  assert.deepEqual(receivedArgs.where, {
    shareToken: 'share-token'
  });
  assert.deepEqual(receivedArgs.include.messages.orderBy, {
    createdAt: 'asc'
  });
});

test('getSharedChat excludes owner and operational metadata from public responses', async () => {
  const chat = {
    id: 'chat-1',
    userId: 'private-user-id',
    title: 'Agriculture discussion',
    category: 'Farmers',
    isShared: true,
    createdAt: new Date('2026-12-01T10:00:00.000Z'),
    messages: [
      {
        id: 'message-1',
        role: 'assistant',
        content: 'Here is the answer',
        category: 'Farmers',
        createdAt: new Date('2026-12-01T10:01:00.000Z'),
        userId: 'private-user-id',
        metadata: {
          citations: [{ title: 'Source one' }],
          acf: { confidence: 0.95 },
          langfuseTraceId: 'private-trace-id',
          artifacts: [
            {
              id: 'artifact-1',
              url: 'https://private.example.com/signed-download'
            }
          ],
          feedback: { score: 1 }
        }
      }
    ]
  };

  prismaMock.chat.findUnique = async () => chat;

  const result = await chatService.getSharedChat('share-token');

  assert.equal(result.id, 'chat-1');
  assert.equal(result.title, 'Agriculture discussion');
  assert.equal(result.category, 'Farmers');
  assert.equal(result.userId, undefined);

  assert.deepEqual(Object.keys(result).sort(), [
    'category',
    'createdAt',
    'id',
    'messages',
    'title'
  ]);

  const publicMessage = result.messages[0];

  assert.equal(publicMessage.id, 'message-1');
  assert.equal(publicMessage.content, 'Here is the answer');
  assert.equal(publicMessage.userId, undefined);

  assert.deepEqual(publicMessage.metadata, {
    citations: [{ title: 'Source one' }],
    acf: { confidence: 0.95 }
  });

  assert.equal(publicMessage.metadata.langfuseTraceId, undefined);
  assert.equal(publicMessage.metadata.artifacts, undefined);
  assert.equal(publicMessage.metadata.feedback, undefined);
});

test('getSharedChat supplies safe defaults when message metadata is missing', async () => {
  prismaMock.chat.findUnique = async () => ({
    id: 'chat-1',
    title: 'Shared discussion',
    category: 'Farmers',
    isShared: true,
    createdAt: new Date(),
    messages: [
      {
        id: 'message-1',
        role: 'assistant',
        content: 'Answer',
        category: 'Farmers',
        createdAt: new Date(),
        metadata: null
      }
    ]
  });

  const result = await chatService.getSharedChat('share-token');

  assert.equal(result.messages[0].metadata, null);
});

test('sendMessage rejects users with inactive subscriptions', async () => {
  subscriptionMock.isSubscriptionActive = async () => false;

  await assert.rejects(
    chatService.sendMessage('user-1', 'Hello'),
    {
      message: 'Subscription not active. Please complete payment to access chat.'
    }
  );
});

test('sendMessage rejects users without a subscription', async () => {
  subscriptionMock.isSubscriptionActive = async () => true;
  subscriptionMock.getCurrentSubscription = async () => null;

  await assert.rejects(
    chatService.sendMessage('user-1', 'Hello'),
    {
      message: 'No subscription found. Please select a plan first.'
    }
  );
});

test('sendMessage rejects an invalid perspective for Free users', async () => {
  subscriptionMock.isSubscriptionActive = async () => true;
  subscriptionMock.getCurrentSubscription = async () => ({
    planType: 'Free'
  });

  await assert.rejects(
    chatService.sendMessage('user-1', 'Hello', 'InvalidCategory'),
    { message: 'Invalid perspective: InvalidCategory' }
  );
});

test('sendMessage rejects an invalid perspective for Integrated users', async () => {
  subscriptionMock.isSubscriptionActive = async () => true;
  subscriptionMock.getCurrentSubscription = async () => ({
    planType: 'Integrated'
  });

  await assert.rejects(
    chatService.sendMessage('user-1', 'Hello', 'InvalidCategory'),
    { message: 'Invalid perspective: InvalidCategory' }
  );
});

test('sendMessage defaults Free users to the Government perspective', async () => {
  subscriptionMock.getCurrentSubscription = async () => ({
    planType: 'Free'
  });

  prismaMock.user.findUnique = async () => ({
    country: 'Kenya'
  });

  prismaMock.chat.create = async ({ data }) => ({
    id: 'chat-1',
    ...data,
    createdAt: new Date('2026-12-05T00:00:00.000Z')
  });

  aiHandlers.askAI = async () => ({
    answer: 'Welcome',
    citations: [],
    acf: null,
    artifacts: [],
    langfuseTraceId: 'trace-1',
    usage: { total_tokens: 10 },
    sessionId: 'chat-1'
  });

  const createdMessages = [];

  prismaMock.message.create = async ({ data }) => {
    createdMessages.push(data);
    return { id: `message-${createdMessages.length}`, ...data };
  };

  const result = await chatService.sendMessage('user-1', 'Hello');

  assert.equal(result.category, 'Government');
  assert.equal(result.messages.length, 2);
  assert.equal(createdMessages[0].category, 'Government');
  assert.equal(createdMessages[1].category, 'Government');
});

test('sendMessage uses a valid perspective selected by a Free user', async () => {
  subscriptionMock.getCurrentSubscription = async () => ({
    planType: 'Free'
  });

  prismaMock.chat.create = async ({ data }) => ({
    id: 'chat-2',
    ...data,
    createdAt: new Date()
  });

  aiHandlers.askAI = async () => ({
    answer: 'NGO response',
    citations: [],
    acf: null,
    artifacts: [],
    langfuseTraceId: 'trace-2',
    usage: { total_tokens: 12 },
    sessionId: 'chat-2'
  });

  prismaMock.message.create = async ({ data }) => ({
    id: 'message-1',
    ...data
  });

  const result = await chatService.sendMessage(
    'user-1',
    'How can we help?',
    'NGOs'
  );

  assert.equal(result.category, 'NGOs');
  assert.equal(result.messages[0].category, 'NGOs');
  assert.equal(result.messages[1].category, 'NGOs');
});

test('sendMessage uses the subscription plan type for paid users', async () => {
  subscriptionMock.getCurrentSubscription = async () => ({
    planType: 'Premium'
  });

  prismaMock.chat.create = async ({ data }) => ({
    id: 'chat-3',
    ...data,
    createdAt: new Date()
  });

  aiHandlers.askAI = async () => ({
    answer: 'Premium response',
    citations: [],
    acf: null,
    artifacts: [],
    langfuseTraceId: 'trace-3',
    usage: { total_tokens: 15 },
    sessionId: 'chat-3'
  });

  prismaMock.message.create = async ({ data }) => ({
    id: 'message-1',
    ...data
  });

  const result = await chatService.sendMessage(
    'user-1',
    'Explain this topic'
  );

  assert.equal(result.category, 'Premium');
  assert.equal(result.messages[0].category, 'Premium');
  assert.equal(result.messages[1].category, 'Premium');
});

test('submitMessageFeedback returns null when the message is not found or unauthorized', async () => {
  let receivedQuery;

  prismaMock.message.findFirst = async (query) => {
    receivedQuery = query;
    return null;
  };

  const result = await chatService.submitMessageFeedback(
    'message-1',
    'user-1',
    1
  );

  assert.equal(result, null);
  assert.deepEqual(receivedQuery, {
    where: {
      id: 'message-1',
      chat: { userId: 'user-1' }
    },
    select: {
      id: true,
      role: true,
      metadata: true
    }
  });
});

test('submitMessageFeedback rejects feedback on a user message', async () => {
  prismaMock.message.findFirst = async () => ({
    id: 'message-1',
    role: 'user',
    metadata: {}
  });

  await assert.rejects(
    chatService.submitMessageFeedback('message-1', 'user-1', 1),
    { message: 'Feedback can only be given on AI answers' }
  );
});

test('submitMessageFeedback rejects AI answers without a trace ID', async () => {
  prismaMock.message.findFirst = async () => ({
    id: 'message-1',
    role: 'assistant',
    metadata: { citations: [] }
  });

  await assert.rejects(
    chatService.submitMessageFeedback('message-1', 'user-1', 1),
    { message: 'This answer cannot be rated' }
  );
});

test('submitMessageFeedback sends feedback upstream and stores it in message metadata', async () => {
  let submittedFeedback;
  let updateQuery;

  const originalMetadata = {
    langfuseTraceId: 'trace-123',
    citations: [{ title: 'Source' }],
    memoryMode: 'session'
  };

  prismaMock.message.findFirst = async () => ({
    id: 'message-1',
    role: 'assistant',
    metadata: originalMetadata
  });

  aiHandlers.submitFeedback = async (feedback) => {
    submittedFeedback = feedback;
  };

  prismaMock.message.update = async (query) => {
    updateQuery = query;
    return {};
  };

  const result = await chatService.submitMessageFeedback(
    'message-1',
    'user-1',
    1,
    'Helpful answer'
  );

  assert.deepEqual(submittedFeedback, {
    traceId: 'trace-123',
    score: 1,
    comment: 'Helpful answer'
  });

  assert.deepEqual(updateQuery.where, { id: 'message-1' });
  assert.equal(updateQuery.data.metadata.langfuseTraceId, 'trace-123');
  assert.equal(updateQuery.data.metadata.feedback.score, 1);
  assert.equal(updateQuery.data.metadata.feedback.comment, 'Helpful answer');
  assert.ok(updateQuery.data.metadata.feedback.submittedAt);
  assert.deepEqual(originalMetadata, {
    langfuseTraceId: 'trace-123',
    citations: [{ title: 'Source' }],
    memoryMode: 'session'
  });

  assert.deepEqual(result, updateQuery.data.metadata.feedback);
});

test('getMessageArtifact returns null when the message is missing or unauthorized', async () => {
  let receivedQuery;

  prismaMock.message.findFirst = async (query) => {
    receivedQuery = query;
    return null;
  };

  const result = await chatService.getMessageArtifact(
    'message-1',
    'artifact-1',
    'user-1'
  );

  assert.equal(result, null);
  assert.deepEqual(receivedQuery.where, {
    id: 'message-1',
    chat: { userId: 'user-1' }
  });
});

test('getMessageArtifact returns null when the artifact does not exist', async () => {
  prismaMock.message.findFirst = async () => ({
    metadata: {
      artifacts: [{ id: 'artifact-2', name: 'report.pdf' }]
    }
  });

  const result = await chatService.getMessageArtifact(
    'message-1',
    'artifact-1',
    'user-1'
  );

  assert.equal(result, null);
});

test('getMessageArtifact returns an artifact that has not expired', async () => {
  const artifact = {
    id: 'artifact-1',
    name: 'report.pdf',
    url: 'https://storage.example/report.pdf'
  };

  prismaMock.message.findFirst = async () => ({
    metadata: {
      artifacts: [artifact],
      artifactsFetchedAt: new Date().toISOString()
    }
  });

  const result = await chatService.getMessageArtifact(
    'message-1',
    'artifact-1',
    'user-1'
  );

  assert.deepEqual(result, { artifact, expired: false });
});

test('getMessageArtifact reports an artifact as expired when its fetch time is missing', async () => {
  const artifact = {
    id: 'artifact-1',
    name: 'report.pdf'
  };

  prismaMock.message.findFirst = async () => ({
    metadata: { artifacts: [artifact] }
  });

  const result = await chatService.getMessageArtifact(
    'message-1',
    'artifact-1',
    'user-1'
  );

  assert.deepEqual(result, { artifact, expired: true });
});

test('archiveChat archives a chat owned by the user', async () => {
  let updateQuery;

  prismaMock.chat.findFirst = async (query) => {
    assert.deepEqual(query.where, {
      id: 'chat-1',
      userId: 'user-1'
    });
    return { id: 'chat-1', userId: 'user-1' };
  };

  prismaMock.chat.update = async (query) => {
    updateQuery = query;
    return { id: 'chat-1', archived: true };
  };

  const result = await chatService.archiveChat('chat-1', 'user-1');

  assert.deepEqual(updateQuery, {
    where: { id: 'chat-1' },
    data: { archived: true }
  });
  assert.deepEqual(result, { id: 'chat-1', archived: true });
});

test('archiveChat rejects a missing or unauthorized chat', async () => {
  prismaMock.chat.findFirst = async () => null;

  await assert.rejects(
    chatService.archiveChat('chat-1', 'user-1'),
    { message: 'Chat not found or unauthorized' }
  );
});

test('unarchiveChat restores a chat owned by the user', async () => {
  let updateQuery;

  prismaMock.chat.findFirst = async () => ({
    id: 'chat-1',
    userId: 'user-1'
  });

  prismaMock.chat.update = async (query) => {
    updateQuery = query;
    return { id: 'chat-1', archived: false };
  };

  const result = await chatService.unarchiveChat('chat-1', 'user-1');

  assert.deepEqual(updateQuery, {
    where: { id: 'chat-1' },
    data: { archived: false }
  });
  assert.deepEqual(result, { id: 'chat-1', archived: false });
});

test('unarchiveChat rejects a missing or unauthorized chat', async () => {
  prismaMock.chat.findFirst = async () => null;

  await assert.rejects(
    chatService.unarchiveChat('chat-1', 'user-1'),
    { message: 'Chat not found or unauthorized' }
  );
});

test('shareChat generates a unique token and enables sharing', async () => {
  let updateQuery;

  prismaMock.chat.findFirst = async () => ({
    id: 'chat-12345678',
    userId: 'user-1'
  });

  prismaMock.chat.update = async (query) => {
    updateQuery = query;
    return query.data;
  };

  const result = await chatService.shareChat(
    'chat-12345678',
    'user-1'
  );

  assert.equal(updateQuery.where.id, 'chat-12345678');
  assert.equal(updateQuery.data.isShared, true);
  assert.match(
    updateQuery.data.shareToken,
    /^chat-123-[a-f0-9]{16}$/
  );
  assert.deepEqual(result, updateQuery.data);
});

test('shareChat rejects a missing or unauthorized chat', async () => {
  prismaMock.chat.findFirst = async () => null;

  await assert.rejects(
    chatService.shareChat('chat-1', 'user-1'),
    { message: 'Chat not found or unauthorized' }
  );
});

test('unshareChat disables sharing and clears the share token', async () => {
  let updateQuery;

  prismaMock.chat.findFirst = async () => ({
    id: 'chat-1',
    userId: 'user-1'
  });

  prismaMock.chat.update = async (query) => {
    updateQuery = query;
    return query.data;
  };

  const result = await chatService.unshareChat('chat-1', 'user-1');

  assert.deepEqual(updateQuery, {
    where: { id: 'chat-1' },
    data: {
      isShared: false,
      shareToken: null
    }
  });
  assert.deepEqual(result, updateQuery.data);
});

test('unshareChat rejects a missing or unauthorized chat', async () => {
  prismaMock.chat.findFirst = async () => null;

  await assert.rejects(
    chatService.unshareChat('chat-1', 'user-1'),
    { message: 'Chat not found or unauthorized' }
  );
});

test('deleteChat returns false when the chat is missing or unauthorized', async () => {
  let deleteCalled = false;
  let deleteSessionCalled = false;

  prismaMock.chat.findFirst = async () => null;
  prismaMock.chat.delete = async () => {
    deleteCalled = true;
  };
  aiHandlers.deleteSession = async () => {
    deleteSessionCalled = true;
  };

  const result = await chatService.deleteChat('chat-1', 'user-1');

  assert.equal(result, false);
  assert.equal(deleteCalled, false);
  assert.equal(deleteSessionCalled, false);
});

test('deleteChat deletes an owned chat and requests session cleanup', async () => {
  let deleteQuery;
  let deletedSessionId;

  prismaMock.chat.findFirst = async (query) => {
    assert.deepEqual(query.where, {
      id: 'chat-1',
      userId: 'user-1'
    });
    return { id: 'chat-1', userId: 'user-1' };
  };

  prismaMock.chat.delete = async (query) => {
    deleteQuery = query;
    return { id: 'chat-1' };
  };

  aiHandlers.deleteSession = async (chatId) => {
    deletedSessionId = chatId;
  };

  const result = await chatService.deleteChat('chat-1', 'user-1');

  assert.deepEqual(deleteQuery, {
    where: { id: 'chat-1' }
  });
  assert.equal(deletedSessionId, 'chat-1');
  assert.equal(result, true);
});

test('updateChatTitle returns null when the chat is missing or unauthorized', async () => {
  let updateCalled = false;

  prismaMock.chat.findFirst = async () => null;
  prismaMock.chat.update = async () => {
    updateCalled = true;
  };

  const result = await chatService.updateChatTitle(
    'chat-1',
    'user-1',
    'Updated title'
  );

  assert.equal(result, null);
  assert.equal(updateCalled, false);
});

test('updateChatTitle updates the title of an owned chat', async () => {
  let updateQuery;

  prismaMock.chat.findFirst = async (query) => {
    assert.deepEqual(query.where, {
      id: 'chat-1',
      userId: 'user-1'
    });
    return { id: 'chat-1', userId: 'user-1' };
  };

  prismaMock.chat.update = async (query) => {
    updateQuery = query;
    return {
      id: 'chat-1',
      title: 'Updated title',
      category: 'Farmers',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-02T00:00:00.000Z')
    };
  };

  const result = await chatService.updateChatTitle(
    'chat-1',
    'user-1',
    'Updated title'
  );

  assert.equal(updateQuery.where.id, 'chat-1');
  assert.deepEqual(updateQuery.data, {
    title: 'Updated title'
  });
  assert.deepEqual(updateQuery.select, {
    id: true,
    title: true,
    category: true,
    createdAt: true,
    updatedAt: true
  });
  assert.equal(result.title, 'Updated title');
});

test('addMessageToExistingChat rejects users with inactive subscriptions', async () => {
  subscriptionMock.isSubscriptionActive = async () => false;

  await assert.rejects(
    chatService.addMessageToExistingChat('chat-1', 'user-1', 'Hello'),
    {
      message: 'Subscription not active. Please complete payment to access chat.'
    }
  );
});

test('addMessageToExistingChat returns null when the chat is missing or unauthorized', async () => {
  let subscriptionLookupCalled = false;

  prismaMock.chat.findFirst = async (query) => {
    assert.deepEqual(query.where, {
      id: 'chat-1',
      userId: 'user-1'
    });
    return null;
  };

  subscriptionMock.getCurrentSubscription = async () => {
    subscriptionLookupCalled = true;
    return { planType: 'Free' };
  };

  const result = await chatService.addMessageToExistingChat(
    'chat-1',
    'user-1',
    'Hello'
  );

  assert.equal(result, null);
  assert.equal(subscriptionLookupCalled, false);
});

test('addMessageToExistingChat rejects users without a subscription', async () => {
  prismaMock.chat.findFirst = async () => ({
    id: 'chat-1',
    userId: 'user-1',
    category: 'Farmers'
  });

  subscriptionMock.getCurrentSubscription = async () => null;

  await assert.rejects(
    chatService.addMessageToExistingChat('chat-1', 'user-1', 'Hello'),
    {
      message: 'No subscription found. Please select a plan first.'
    }
  );
});

test('addMessageToExistingChat rejects an invalid perspective for Free users', async () => {
  prismaMock.chat.findFirst = async () => ({
    id: 'chat-1',
    userId: 'user-1',
    category: 'Farmers'
  });

  subscriptionMock.getCurrentSubscription = async () => ({
    planType: 'Free'
  });

  await assert.rejects(
    chatService.addMessageToExistingChat(
      'chat-1',
      'user-1',
      'Hello',
      'InvalidCategory'
    ),
    {
      message: 'Invalid perspective: InvalidCategory'
    }
  );
});

test('addMessageToExistingChat reuses an active session and saves both messages', async () => {
  const createdMessages = [];
  let aiRequest;

  subscriptionMock.getCurrentSubscription = async () => ({
    planType: 'Free'
  });

  prismaMock.chat.findFirst = async () => ({
    id: 'chat-1',
    userId: 'user-1',
    category: 'Farmers'
  });

  prismaMock.message.findFirst = async (query) => {
    if (query.where.role === 'assistant') {
      return {
        createdAt: new Date('2026-12-04T10:00:00.000Z'),
        metadata: { memoryMode: 'session' }
      };
    }

    return { category: 'Farmers' };
  };

  prismaMock.user.findUnique = async () => ({
    country: 'Kenya'
  });

  aiHandlers.isSessionLikelyExpired = () => false;

  aiHandlers.askAI = async (request) => {
    aiRequest = request;
    return {
      answer: 'Here is the farming guidance.',
      citations: [],
      acf: null,
      artifacts: [],
      langfuseTraceId: 'trace-session',
      usage: { total_tokens: 25 }
    };
  };

  prismaMock.message.create = async ({ data }) => {
    const created = {
      id: `message-${createdMessages.length + 1}`,
      ...data
    };
    createdMessages.push(created);
    return created;
  };

  prismaMock.chat.findUnique = async () => ({
    id: 'chat-1',
    title: 'Farming discussion',
    category: 'Farmers',
    messages: createdMessages
  });

  const result = await chatService.addMessageToExistingChat(
    'chat-1',
    'user-1',
    'How can I improve my crop yield?'
  );

  assert.equal(aiRequest.sessionId, 'chat-1');
  assert.equal(aiRequest.chatHistory, null);
  assert.equal(aiRequest.planType, 'Free');
  assert.deepEqual(aiRequest.userProfile, {
    country: 'Kenya',
    plan_type: 'Free',
    category: 'Farmers'
  });

  assert.equal(createdMessages.length, 2);
  assert.equal(createdMessages[0].role, 'user');
  assert.equal(createdMessages[1].role, 'assistant');
  assert.equal(createdMessages[0].category, 'Farmers');
  assert.equal(createdMessages[1].category, 'Farmers');
  assert.equal(createdMessages[1].metadata.memoryMode, 'session');

  assert.equal(result.id, 'chat-1');
  assert.equal(result.messages.length, 2);
  assert.deepEqual(result.tokenUsage, { total_tokens: 25 });
});

test('addMessageToExistingChat replays history when the previous session is unavailable', async () => {
  let aiRequest;
  let historyQuery;

  subscriptionMock.getCurrentSubscription = async () => ({
    planType: 'Premium'
  });

  prismaMock.chat.findFirst = async () => ({
    id: 'chat-2',
    userId: 'user-1',
    category: 'Agribusinesses'
  });

  prismaMock.message.findFirst = async (query) => {
    if (query.where.role === 'assistant') {
      return {
        createdAt: new Date('2026-12-04T10:00:00.000Z'),
        metadata: { memoryMode: 'history' }
      };
    }

    return null;
  };

  prismaMock.user.findUnique = async () => ({
    country: 'Kenya'
  });

  prismaMock.message.findMany = async (query) => {
    historyQuery = query;
    return [
      { role: 'assistant', content: 'Previous answer' },
      { role: 'user', content: 'Previous question' }
    ];
  };

  aiHandlers.askAI = async (request) => {
    aiRequest = request;
    return {
      answer: 'A new response',
      citations: [],
      acf: null,
      artifacts: [],
      langfuseTraceId: 'trace-history',
      usage: { total_tokens: 30 }
    };
  };

  prismaMock.message.create = async ({ data }) => ({
    id: `message-${data.role}`,
    ...data
  });

  prismaMock.chat.findUnique = async () => ({
    id: 'chat-2',
    messages: []
  });

  await chatService.addMessageToExistingChat(
    'chat-2',
    'user-1',
    'Continue the discussion'
  );

  assert.equal(aiRequest.sessionId, null);
  assert.deepEqual(aiRequest.chatHistory, [
    { role: 'user', content: 'Previous question' },
    { role: 'assistant', content: 'Previous answer' }
  ]);

  assert.deepEqual(historyQuery, {
    where: { chatId: 'chat-2' },
    orderBy: { createdAt: 'desc' },
    take: 20,
    select: { role: true, content: true }
  });

  assert.deepEqual(aiRequest.userProfile, {
    country: 'Kenya',
    plan_type: 'Premium',
    category: 'Agribusinesses'
  });
});

test('addMessageToExistingChat uses a valid perspective selected by a Free user', async () => {
  let aiRequest;

  subscriptionMock.getCurrentSubscription = async () => ({
    planType: 'Free'
  });

  prismaMock.chat.findFirst = async () => ({
    id: 'chat-3',
    userId: 'user-1',
    category: 'Government'
  });

  prismaMock.user.findUnique = async () => ({
    country: 'Kenya'
  });

  prismaMock.message.findFirst = async () => null;

  aiHandlers.askAI = async (request) => {
    aiRequest = request;

    return {
      answer: 'An NGO-focused response',
      citations: [],
      acf: null,
      artifacts: [],
      langfuseTraceId: 'trace-perspective',
      usage: { total_tokens: 20 }
    };
  };

  prismaMock.message.create = async ({ data }) => ({
    id: `message-${data.role}`,
    ...data
  });

  prismaMock.chat.findUnique = async () => ({
    id: 'chat-3',
    messages: []
  });

  await chatService.addMessageToExistingChat(
    'chat-3',
    'user-1',
    'How can NGOs support farmers?',
    'NGOs'
  );

  assert.deepEqual(aiRequest.userProfile, {
    country: 'Kenya',
    plan_type: 'Free',
    category: 'NGOs'
  });
});

test('addMessageToExistingChat retains the latest message category when no perspective is selected', async () => {
  let aiRequest;
  let messageFindFirstCalls = 0;

  subscriptionMock.getCurrentSubscription = async () => ({
    planType: 'Free'
  });

  prismaMock.chat.findFirst = async () => ({
    id: 'chat-4',
    userId: 'user-1',
    category: 'Government'
  });

  prismaMock.message.findFirst = async () => {
    messageFindFirstCalls += 1;

    if (messageFindFirstCalls === 1) {
      return { category: 'NGOs' };
    }

    return null;
  };

  prismaMock.user.findUnique = async () => ({
    country: 'Kenya'
  });

  prismaMock.message.findMany = async () => [];

  aiHandlers.askAI = async (request) => {
    aiRequest = request;

    return {
      answer: 'A response using the previous category',
      citations: [],
      acf: null,
      artifacts: [],
      langfuseTraceId: 'trace-category',
      usage: { total_tokens: 20 }
    };
  };

  prismaMock.message.create = async ({ data }) => ({
    id: `message-${data.role}`,
    ...data
  });

  prismaMock.chat.findUnique = async () => ({
    id: 'chat-4',
    messages: []
  });

  await chatService.addMessageToExistingChat(
    'chat-4',
    'user-1',
    'Continue with the previous topic'
  );

  assert.equal(messageFindFirstCalls, 2);
  assert.equal(aiRequest.userProfile.category, 'NGOs');
  assert.equal(aiRequest.sessionId, null);
});

test('addMessageToExistingChat falls back to history when the previous session has expired', async () => {
  let aiRequest;
  let savedAssistantMessage;

  subscriptionMock.getCurrentSubscription = async () => ({
    planType: 'Premium'
  });

  prismaMock.chat.findFirst = async () => ({
    id: 'chat-5',
    userId: 'user-1',
    category: 'Agribusinesses'
  });

  prismaMock.message.findFirst = async () => ({
    createdAt: new Date('2026-12-01T10:00:00.000Z'),
    metadata: { memoryMode: 'session' }
  });

  aiHandlers.isSessionLikelyExpired = () => true;

  prismaMock.user.findUnique = async () => ({
    country: 'Kenya'
  });

  prismaMock.message.findMany = async () => [
    { role: 'assistant', content: 'Earlier answer' },
    { role: 'user', content: 'Earlier question' }
  ];

  aiHandlers.askAI = async (request) => {
    aiRequest = request;

    return {
      answer: 'A response after session expiry',
      citations: [],
      acf: null,
      artifacts: [],
      langfuseTraceId: 'trace-expired',
      usage: { total_tokens: 25 }
    };
  };

  prismaMock.message.create = async ({ data }) => {
    if (data.role === 'assistant') {
      savedAssistantMessage = data;
    }

    return {
      id: `message-${data.role}`,
      ...data
    };
  };

  prismaMock.chat.findUnique = async () => ({
    id: 'chat-5',
    messages: []
  });

  await chatService.addMessageToExistingChat(
    'chat-5',
    'user-1',
    'Continue after the session expired'
  );

  assert.equal(aiRequest.sessionId, null);
  assert.deepEqual(aiRequest.chatHistory, [
    { role: 'user', content: 'Earlier question' },
    { role: 'assistant', content: 'Earlier answer' }
  ]);
  assert.equal(savedAssistantMessage.metadata.memoryMode, 'history');
});

test('sendMessage deletes the newly created chat when the AI request fails', async () => {
  let deleteQuery;

  subscriptionMock.getCurrentSubscription = async () => ({
    planType: 'Premium'
  });

  prismaMock.user.findUnique = async () => ({
    country: 'Kenya'
  });

  prismaMock.chat.create = async () => ({
    id: 'chat-failed'
  });

  prismaMock.chat.delete = async (query) => {
    deleteQuery = query;
    return { id: 'chat-failed' };
  };

  aiHandlers.askAI = async () => {
    throw new Error('AI service unavailable');
  };

  await assert.rejects(
    chatService.sendMessage('user-1', 'Help me understand this topic'),
    {
      message: 'AI service unavailable'
    }
  );

  assert.deepEqual(deleteQuery, {
    where: { id: 'chat-failed' }
  });
});

test('sendMessage preserves the AI error when deleting the failed chat also fails', async () => {
  let deleteQuery;

  subscriptionMock.getCurrentSubscription = async () => ({
    planType: 'Premium'
  });

  prismaMock.user.findUnique = async () => ({
    country: 'Kenya'
  });

  prismaMock.chat.create = async () => ({
    id: 'chat-cleanup-failed'
  });

  prismaMock.chat.delete = async (query) => {
    deleteQuery = query;
    throw new Error('Database cleanup failed');
  };

  aiHandlers.askAI = async () => {
    throw new Error('AI service unavailable');
  };

  await assert.rejects(
    chatService.sendMessage('user-1', 'Help me understand this topic'),
    {
      message: 'AI service unavailable'
    }
  );

  assert.deepEqual(deleteQuery, {
    where: { id: 'chat-cleanup-failed' }
  });
});

test('sendMessage stores the selected perspective on both messages', async () => {
  const savedMessages = [];

  subscriptionMock.getCurrentSubscription = async () => ({
    planType: 'Free'
  });

  prismaMock.user.findUnique = async () => ({
    country: 'Kenya'
  });

  prismaMock.chat.create = async () => ({
    id: 'chat-perspective'
  });

  aiHandlers.askAI = async () => ({
    answer: 'An agriculture-focused response',
    citations: [],
    acf: null,
    artifacts: [],
    langfuseTraceId: 'trace-perspective',
    usage: { total_tokens: 35 }
  });

  prismaMock.message.create = async ({ data }) => {
    savedMessages.push(data);

    return {
      id: `message-${data.role}`,
      ...data
    };
  };

  prismaMock.chat.findUnique = async () => ({
    id: 'chat-perspective',
    messages: []
  });

  await chatService.sendMessage(
    'user-1',
    'How can farmers improve their yields?',
    'Farmers'
  );

  assert.equal(savedMessages.length, 2);
  assert.equal(savedMessages[0].role, 'user');
  assert.equal(savedMessages[0].category, 'Farmers');
  assert.equal(savedMessages[1].role, 'assistant');
  assert.equal(savedMessages[1].category, 'Farmers');
});

test('addMessageToExistingChat does not save messages when the AI request fails', async () => {
  let messageCreateCalls = 0;

  subscriptionMock.getCurrentSubscription = async () => ({
    planType: 'Premium'
  });

  prismaMock.chat.findFirst = async () => ({
    id: 'chat-ai-failure',
    userId: 'user-1',
    category: 'Premium'
  });

  prismaMock.message.findFirst = async () => ({
    createdAt: new Date('2026-12-04T10:00:00.000Z'),
    metadata: { memoryMode: 'session' }
  });

  aiHandlers.isSessionLikelyExpired = () => false;

  aiHandlers.askAI = async () => {
    throw new Error('AI service unavailable');
  };

  prismaMock.message.create = async () => {
    messageCreateCalls += 1;
    return {};
  };

  await assert.rejects(
    chatService.addMessageToExistingChat(
      'chat-ai-failure',
      'user-1',
      'Continue the discussion'
    ),
    {
      message: 'AI service unavailable'
    }
  );

  assert.equal(messageCreateCalls, 0);
});

test('addMessageToExistingChat uses a null country when the user has no country', async () => {
  let aiRequest;

  subscriptionMock.getCurrentSubscription = async () => ({
    planType: 'Premium'
  });

  prismaMock.chat.findFirst = async () => ({
    id: 'chat-no-country',
    userId: 'user-1',
    category: 'Premium'
  });

  prismaMock.message.findFirst = async () => ({
    createdAt: new Date('2026-12-04T10:00:00.000Z'),
    metadata: { memoryMode: 'session' }
  });

  aiHandlers.isSessionLikelyExpired = () => false;

  prismaMock.user.findUnique = async () => null;

  aiHandlers.askAI = async (request) => {
    aiRequest = request;

    return {
      answer: 'A response without country information',
      citations: [],
      acf: null,
      artifacts: [],
      langfuseTraceId: 'trace-no-country',
      usage: { total_tokens: 15 }
    };
  };

  prismaMock.message.create = async ({ data }) => ({
    id: `message-${data.role}`,
    ...data
  });

  prismaMock.chat.findUnique = async () => ({
    id: 'chat-no-country',
    messages: []
  });

  await chatService.addMessageToExistingChat(
    'chat-no-country',
    'user-1',
    'Continue the discussion'
  );

  assert.deepEqual(aiRequest.userProfile, {
    country: null,
    plan_type: 'Premium',
    category: 'Premium'
  });
});

test('addMessageToExistingChat uses history mode when no previous assistant message exists', async () => {
  let aiRequest;
  let savedAssistantMessage;

  subscriptionMock.getCurrentSubscription = async () => ({
    planType: 'Premium'
  });

  prismaMock.chat.findFirst = async () => ({
    id: 'chat-no-assistant',
    userId: 'user-1',
    category: 'Premium'
  });

  prismaMock.message.findFirst = async () => null;

  prismaMock.user.findUnique = async () => ({
    country: 'Kenya'
  });

  prismaMock.message.findMany = async () => [];

  aiHandlers.askAI = async (request) => {
    aiRequest = request;

    return {
      answer: 'The first assistant response',
      citations: [],
      acf: null,
      artifacts: [],
      langfuseTraceId: 'trace-first-response',
      usage: { total_tokens: 15 }
    };
  };

  prismaMock.message.create = async ({ data }) => {
    if (data.role === 'assistant') {
      savedAssistantMessage = data;
    }

    return {
      id: `message-${data.role}`,
      ...data
    };
  };

  prismaMock.chat.findUnique = async () => ({
    id: 'chat-no-assistant',
    messages: []
  });

  await chatService.addMessageToExistingChat(
    'chat-no-assistant',
    'user-1',
    'Start the discussion'
  );

  assert.equal(aiRequest.sessionId, null);
  assert.deepEqual(aiRequest.chatHistory, []);
  assert.equal(savedAssistantMessage.metadata.memoryMode, 'history');
});

test('sendMessage logs RAG traces and warns when the returned session ID differs', async () => {
  const originalLog = console.log;
  const originalWarn = console.warn;
  const logCalls = [];
  const warnCalls = [];

  try {
    subscriptionMock.getCurrentSubscription = async () => ({
      planType: 'Premium'
    });

    prismaMock.chat.create = async ({ data }) => ({
      id: 'chat-trace-1',
      ...data,
      createdAt: new Date('2026-12-05T00:00:00.000Z')
    });

    const trace = {
      requestId: 'request-123',
      steps: ['retrieve', 'generate']
    };

    aiHandlers.askAI = async () => ({
      answer: 'Here is the response.',
      trace,
      citations: [],
      acf: null,
      artifacts: [],
      langfuseTraceId: 'langfuse-123',
      usage: { total_tokens: 20 },
      sessionId: 'different-session-id'
    });

    console.log = (...args) => logCalls.push(args);
    console.warn = (...args) => warnCalls.push(args);

    prismaMock.message.create = async ({ data }) => ({
      id: `message-${data.role}`,
      ...data
    });

    const result = await chatService.sendMessage(
      'user-1',
      'Explain this topic'
    );

    assert.equal(result.id, 'chat-trace-1');
    assert.equal(result.messages.length, 2);

    assert.equal(logCalls.length, 1);
    assert.equal(
      logCalls[0][0],
      'RAG trace for chat chat-trace-1:'
    );
    assert.equal(logCalls[0][1], JSON.stringify(trace));

    assert.equal(warnCalls.length, 1);
    assert.equal(
      warnCalls[0][0],
      'RAG returned session different-session-id for chat chat-trace-1; conversation memory may not persist.'
    );
  } finally {
    console.log = originalLog;
    console.warn = originalWarn;
  }
});

test('deleteChat succeeds when upstream session cleanup fails', async () => {
  let databaseDeleteCalled = false;
  let cleanupCalled = false;

  prismaMock.chat.findFirst = async () => ({
    id: 'chat-1',
    userId: 'user-1'
  });

  prismaMock.chat.delete = async () => {
    databaseDeleteCalled = true;
    return { id: 'chat-1' };
  };

  aiHandlers.deleteSession = async (chatId) => {
    cleanupCalled = true;
    assert.equal(chatId, 'chat-1');
    throw new Error('RAG cleanup unavailable');
  };

  const result = await chatService.deleteChat('chat-1', 'user-1');

  // Allow the rejected cleanup promise and its catch handler to run.
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(databaseDeleteCalled, true);
  assert.equal(cleanupCalled, true);
  assert.equal(result, true);
});
