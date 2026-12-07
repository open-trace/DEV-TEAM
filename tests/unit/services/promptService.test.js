// Unit tests for the prompt service.
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const originalLoad = Module._load;

let promptService;
let prismaMock;
let chatsResult;
let findManyCalls;
let findManyError;

const servicePath = require.resolve('../../../src/services/promptService');

const loadPromptService = () => {
  delete require.cache[servicePath];

  Module._load = function (request, parent, isMain) {
    if (
      request === '../utils/prismaClient' &&
      parent?.filename === servicePath
    ) {
      return prismaMock;
    }

    return originalLoad.call(this, request, parent, isMain);
  };

  try {
    promptService = require(servicePath);
  } finally {
    Module._load = originalLoad;
  }

  return promptService;
};

const makeMessage = (id, role, content, createdAt) => ({
  id,
  role,
  content,
  createdAt: createdAt || new Date('2026-01-01T10:00:00.000Z')
});

const makeChat = (id, messages, createdAt) => ({
  id,
  messages,
  createdAt: createdAt || new Date('2026-01-01T09:00:00.000Z')
});

test.beforeEach(() => {
  chatsResult = [];
  findManyCalls = [];
  findManyError = null;

  prismaMock = {
    chat: {
      findMany: async (query) => {
        findManyCalls.push(query);

        if (findManyError) {
          throw findManyError;
        }

        return chatsResult;
      }
    }
  };

  loadPromptService();
});

test.afterEach(() => {
  Module._load = originalLoad;
  delete require.cache[servicePath];
});

test('prompt service exports getUserPrompts', () => {
  assert.equal(typeof promptService.getUserPrompts, 'function');
  assert.deepEqual(Object.keys(promptService), ['getUserPrompts']);
});

test('getUserPrompts queries chats belonging to the supplied user', async () => {
  await promptService.getUserPrompts('user-123');

  assert.equal(findManyCalls.length, 1);
  assert.deepEqual(findManyCalls[0], {
    where: { userId: 'user-123' },
    include: {
      messages: {
        orderBy: { createdAt: 'asc' }
      }
    },
    orderBy: { createdAt: 'desc' }
  });
});

test('getUserPrompts returns an empty array when the user has no chats', async () => {
  chatsResult = [];

  const result = await promptService.getUserPrompts('user-123');

  assert.deepEqual(result, []);
  assert.equal(findManyCalls.length, 1);
});

test('getUserPrompts extracts a single user question and assistant answer', async () => {
  const questionDate = new Date('2026-02-10T08:30:00.000Z');

  chatsResult = [
    makeChat('chat-1', [
      makeMessage('message-1', 'user', 'What is agriculture?', questionDate),
      makeMessage(
        'message-2',
        'assistant',
        'Agriculture is the practice of farming.',
        new Date('2026-02-10T08:31:00.000Z')
      )
    ])
  ];

  const result = await promptService.getUserPrompts('user-123');

  assert.deepEqual(result, [
    {
      id: 'message-1',
      question: 'What is agriculture?',
      answer: 'Agriculture is the practice of farming.',
      chatId: 'chat-1',
      createdAt: questionDate
    }
  ]);
});

test('getUserPrompts extracts multiple question and answer pairs from one chat', async () => {
  const firstDate = new Date('2026-02-10T08:30:00.000Z');
  const secondDate = new Date('2026-02-10T08:35:00.000Z');

  chatsResult = [
    makeChat('chat-1', [
      makeMessage('message-1', 'user', 'First question', firstDate),
      makeMessage('message-2', 'assistant', 'First answer'),
      makeMessage('message-3', 'user', 'Second question', secondDate),
      makeMessage('message-4', 'assistant', 'Second answer')
    ])
  ];

  const result = await promptService.getUserPrompts('user-123');

  assert.equal(result.length, 2);

  assert.deepEqual(result[0], {
    id: 'message-1',
    question: 'First question',
    answer: 'First answer',
    chatId: 'chat-1',
    createdAt: firstDate
  });

  assert.deepEqual(result[1], {
    id: 'message-3',
    question: 'Second question',
    answer: 'Second answer',
    chatId: 'chat-1',
    createdAt: secondDate
  });
});

test('getUserPrompts extracts prompts from multiple chats in returned order', async () => {
  chatsResult = [
    makeChat('newest-chat', [
      makeMessage('message-1', 'user', 'Question from newest chat'),
      makeMessage('message-2', 'assistant', 'Answer from newest chat')
    ]),
    makeChat('older-chat', [
      makeMessage('message-3', 'user', 'Question from older chat'),
      makeMessage('message-4', 'assistant', 'Answer from older chat')
    ])
  ];

  const result = await promptService.getUserPrompts('user-123');

  assert.equal(result.length, 2);

  assert.deepEqual(
    result.map((prompt) => prompt.chatId),
    ['newest-chat', 'older-chat']
  );

  assert.deepEqual(
    result.map((prompt) => prompt.question),
    ['Question from newest chat', 'Question from older chat']
  );
});

test('getUserPrompts ignores an assistant message without a user question', async () => {
  chatsResult = [
    makeChat('chat-1', [
      makeMessage('message-1', 'assistant', 'Unprompted assistant message'),
      makeMessage('message-2', 'assistant', 'Another assistant message')
    ])
  ];

  const result = await promptService.getUserPrompts('user-123');

  assert.deepEqual(result, []);
});

test('getUserPrompts ignores a user message without a following assistant answer', async () => {
  chatsResult = [
    makeChat('chat-1', [
      makeMessage('message-1', 'user', 'Unanswered question')
    ])
  ];

  const result = await promptService.getUserPrompts('user-123');

  assert.deepEqual(result, []);
});

test('getUserPrompts ignores pairs whose roles are not user followed by assistant', async () => {
  chatsResult = [
    makeChat('chat-1', [
      makeMessage('message-1', 'system', 'System instruction'),
      makeMessage('message-2', 'assistant', 'Assistant response'),
      makeMessage('message-3', 'user', 'Valid question'),
      makeMessage('message-4', 'assistant', 'Valid answer'),
      makeMessage('message-5', 'assistant', 'Unexpected assistant message'),
      makeMessage('message-6', 'user', 'Unexpected user message')
    ])
  ];

  const result = await promptService.getUserPrompts('user-123');

  assert.deepEqual(result, [
    {
      id: 'message-3',
      question: 'Valid question',
      answer: 'Valid answer',
      chatId: 'chat-1',
      createdAt: new Date('2026-01-01T10:00:00.000Z')
    }
  ]);
});

test('getUserPrompts does not shift pairing after an invalid message pair', async () => {
  chatsResult = [
    makeChat('chat-1', [
      makeMessage('message-1', 'assistant', 'Assistant first'),
      makeMessage('message-2', 'user', 'User second'),
      makeMessage('message-3', 'user', 'Valid question'),
      makeMessage('message-4', 'assistant', 'Valid answer')
    ])
  ];

  const result = await promptService.getUserPrompts('user-123');

  assert.equal(result.length, 1);
  assert.equal(result[0].id, 'message-3');
  assert.equal(result[0].question, 'Valid question');
  assert.equal(result[0].answer, 'Valid answer');
});

test('getUserPrompts ignores an incomplete final message in an odd-length array', async () => {
  chatsResult = [
    makeChat('chat-1', [
      makeMessage('message-1', 'user', 'First question'),
      makeMessage('message-2', 'assistant', 'First answer'),
      makeMessage('message-3', 'user', 'Unanswered final question')
    ])
  ];

  const result = await promptService.getUserPrompts('user-123');

  assert.equal(result.length, 1);
  assert.equal(result[0].question, 'First question');
  assert.equal(result[0].answer, 'First answer');
});

test('getUserPrompts handles chats with empty message arrays', async () => {
  chatsResult = [
    makeChat('chat-1', []),
    makeChat('chat-2', [
      makeMessage('message-1', 'user', 'Question'),
      makeMessage('message-2', 'assistant', 'Answer')
    ])
  ];

  const result = await promptService.getUserPrompts('user-123');

  assert.equal(result.length, 1);
  assert.equal(result[0].chatId, 'chat-2');
});

test('getUserPrompts preserves empty question and answer content', async () => {
  chatsResult = [
    makeChat('chat-1', [
      makeMessage('message-1', 'user', ''),
      makeMessage('message-2', 'assistant', '')
    ])
  ];

  const result = await promptService.getUserPrompts('user-123');

  assert.deepEqual(result, [
    {
      id: 'message-1',
      question: '',
      answer: '',
      chatId: 'chat-1',
      createdAt: new Date('2026-01-01T10:00:00.000Z')
    }
  ]);
});

test('getUserPrompts preserves message IDs, content, chat IDs and timestamps', async () => {
  const createdAt = new Date('2026-03-15T12:45:30.000Z');

  chatsResult = [
    makeChat('chat-special-456', [
      makeMessage(
        'message-special-789',
        'user',
        'How can I improve crop yields?',
        createdAt
      ),
      makeMessage(
        'answer-special-789',
        'assistant',
        'Use soil testing and suitable crop varieties.'
      )
    ])
  ];

  const result = await promptService.getUserPrompts('user-123');

  assert.equal(result[0].id, 'message-special-789');
  assert.equal(result[0].question, 'How can I improve crop yields?');
  assert.equal(
    result[0].answer,
    'Use soil testing and suitable crop varieties.'
  );
  assert.equal(result[0].chatId, 'chat-special-456');
  assert.equal(result[0].createdAt, createdAt);
});

test('getUserPrompts passes an empty user ID to Prisma without modifying it', async () => {
  await promptService.getUserPrompts('');

  assert.deepEqual(findManyCalls[0].where, {
    userId: ''
  });
});

test('getUserPrompts propagates Prisma database errors', async () => {
  const expectedError = new Error('Database connection failed');
  findManyError = expectedError;

  await assert.rejects(
    promptService.getUserPrompts('user-123'),
    expectedError
  );

  assert.equal(findManyCalls.length, 1);
});

test('getUserPrompts does not mutate the returned chat or message data', async () => {
  const messages = [
    makeMessage('message-1', 'user', 'Original question'),
    makeMessage('message-2', 'assistant', 'Original answer')
  ];

  const chat = makeChat('chat-1', messages);
  chatsResult = [chat];

  const originalChat = structuredClone(chat);

  await promptService.getUserPrompts('user-123');

  assert.deepEqual(chat, originalChat);
});
