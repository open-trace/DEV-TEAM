# Backend Unit Tests

## Overview

This directory contains automated tests for the OpenTrace DEV-TEAM backend. The tests help verify the behaviour of backend services, controllers, middleware, routes and server integrations.

The test suite uses Node.js's built-in test runner.

## Test Structure

```text
tests/
├── unit/
│   ├── controllers/
│   ├── middleware/
│   ├── routes/
│   └── services/
└── integration/
```

### Unit Tests

Unit tests verify individual backend components in isolation, using mocks where appropriate to avoid unnecessary dependencies on external services.

Coverage includes:

- **Controllers:** Request handling, response status codes, validation and error handling.
- **Middleware:** Authentication, authorization and request processing.
- **Routes:** Route registration, HTTP methods and middleware integration.
- **Services:** Business logic, database interactions and external service handling.

### Integration Tests

Integration tests verify that selected backend components work together, including server endpoints and HTTP responses.

## Running the Tests

Run the complete test suite from the project root:

```bash
npm test
```

Run an individual test file:

```bash
node --test tests/unit/services/chatService.test.js
```

Run all unit tests:

```bash
node --test tests/unit/**/*.test.js
```

Run the server integration tests:

```bash
node --test tests/integration/server.integration.test.js
```

## Test Files Updated

The recent unit-testing work included updates to the following files:

| Test file | Area |
|---|---|
| `controllers/chatController.test.js` | Chat controller |
| `controllers/userController.test.js` | User controller |
| `middleware/authMiddleware.test.js` | Authentication middleware |
| `routes/authRoutes.test.js` | Authentication routes |
| `routes/routeTestUtils.js` | Shared route testing utilities |
| `services/chatService.test.js` | Chat service |
| `services/subscriptionService.test.js` | Subscription service |
| `services/userService.test.js` | User service |

## Latest Test Results

The complete test suite was successfully executed after the updates.

| Metric | Result |
|---|---:|
| Total tests | 861 |
| Passed | 861 |
| Failed | 0 |
| Skipped | 0 |

**Result: All 861 tests passed.**

## Testing Guidelines

When adding or modifying tests:

1. Follow the existing test structure and conventions.
2. Test successful operations and failure scenarios.
3. Mock external dependencies where appropriate.
4. Keep test expectations consistent with the existing application implementation.
5. Avoid modifying production code solely to make a test pass.
6. Run the relevant test file after making changes.
7. Run the complete test suite before submitting a Pull Request.
