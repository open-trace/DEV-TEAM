const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

let serviceCalls = [];
let serviceResult = [];
let serviceError = null;

const promptServiceMock = {
  getUserPrompts: async (...args) => {
    serviceCalls.push(args);

    if (serviceError) {
      throw serviceError;
    }

    return serviceResult;
  },
};

const originalLoad = Module._load;

Module._load = function (request, parent, isMain) {
  if (parent?.filename?.endsWith('/src/controllers/promptController.js')
      && request === '../services/promptService') {
    return promptServiceMock;
  }

  return originalLoad.call(this, request, parent, isMain);
};

const promptController = require('../../../src/controllers/promptController');

Module._load = originalLoad;

function resetMocks() {
  serviceCalls = [];
  serviceResult = [];
  serviceError = null;
}

function makeResponse() {
  return {
    statusCode: null,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

function makeRequest({
  user = { id: 'user-1', email: 'user@example.com' },
} = {}) {
  return { user };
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

test.beforeEach(resetMocks);

// -----------------------------------------------------------------------------
// Exported handlers
// -----------------------------------------------------------------------------

test('exports the expected prompt controller handler', () => {
  assert.deepEqual(Object.keys(promptController), ['getMyPrompts']);
  assert.equal(typeof promptController.getMyPrompts, 'function');
});

// -----------------------------------------------------------------------------
// Get user prompts
// -----------------------------------------------------------------------------

test('getMyPrompts passes the authenticated user ID to the prompt service', async () => {
  const prompts = [
    {
      id: 'message-1',
      question: 'What is climate-smart agriculture?',
      answer: 'It is an approach to agriculture that addresses climate change.',
      chatId: 'chat-1',
      createdAt: new Date('2026-01-01T10:00:00.000Z'),
    },
  ];
  serviceResult = prompts;

  const { res } = await invoke(promptController.getMyPrompts);

  assert.deepEqual(serviceCalls, [['user-1']]);
  assert.equal(res.statusCode, null);
  assert.deepEqual(res.body, prompts);
});

test('getMyPrompts returns the prompts supplied by the service unchanged', async () => {
  const prompts = [
    {
      id: 'message-1',
      question: 'Question one',
      answer: 'Answer one',
      chatId: 'chat-1',
      createdAt: new Date('2026-02-01T08:00:00.000Z'),
    },
    {
      id: 'message-2',
      question: 'Question two',
      answer: 'Answer two',
      chatId: 'chat-2',
      createdAt: new Date('2026-02-02T09:00:00.000Z'),
    },
  ];
  serviceResult = prompts;

  const { res } = await invoke(promptController.getMyPrompts);

  assert.strictEqual(res.body, prompts);
  assert.equal(res.body.length, 2);
});

test('getMyPrompts uses the authenticated user ID for another user', async () => {
  serviceResult = [];

  await invoke(promptController.getMyPrompts, {
    user: { id: 'another-user', email: 'another@example.com' },
  });

  assert.deepEqual(serviceCalls, [['another-user']]);
});

test('getMyPrompts returns an empty array when the user has no prompts', async () => {
  serviceResult = [];

  const { res } = await invoke(promptController.getMyPrompts);

  assert.deepEqual(serviceCalls, [['user-1']]);
  assert.deepEqual(res.body, []);
});

test('getMyPrompts returns 500 when the prompt service throws', async () => {
  serviceError = new Error('Database connection failed');

  const { res } = await withMutedConsoleError(() =>
    invoke(promptController.getMyPrompts),
  );

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, {
    message: 'Failed to fetch prompts',
  });
});

test('getMyPrompts does not expose the underlying service error', async () => {
  serviceError = new Error('Sensitive database details');

  const { res } = await withMutedConsoleError(() =>
    invoke(promptController.getMyPrompts),
  );

  assert.equal(res.statusCode, 500);
  assert.equal(res.body.message, 'Failed to fetch prompts');
  assert.equal(
    JSON.stringify(res.body).includes('Sensitive database details'),
    false,
  );
});
