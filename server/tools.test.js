import assert from 'node:assert/strict';
import test from 'node:test';

import { executeTool, getEvents, getOpenAITools, getTasks, selectOpenAIToolsForTurn, setMachineActionApprovalHandler, setUiNotifier } from './tools.js';

test('cognitive map tool opens the selected mode and bounds prefilled user text', async () => {
  const notifications = [];
  setUiNotifier((message) => notifications.push(message));
  try {
    const result = await executeTool('show_cognitive_map', {
      mode: 'project',
      idea: `  ${'A'.repeat(3100)}  `,
      context: `  ${'B'.repeat(7100)}  `,
    });

    assert.deepEqual(result, { shown: true, mode: 'project', prefilled: true });
    assert.deepEqual(notifications, [{
      type: 'show_cognitive_map',
      mode: 'project',
      idea: 'A'.repeat(3000),
      context: 'B'.repeat(7000),
    }]);
  } finally {
    setUiNotifier(null);
  }
});

test('show_tools opens the games menu section', async () => {
  const notifications = [];
  setUiNotifier((message) => notifications.push(message));
  try {
    const result = await executeTool('show_tools', { section: 'games' });
    assert.deepEqual(result, { shown: true, section: 'games' });
    assert.deepEqual(notifications, [{ type: 'show_tools', section: 'games' }]);
  } finally {
    setUiNotifier(null);
  }
});

test('machine-control tools are denied unless the connected user approves them', async () => {
  const approvalRequests = [];
  setMachineActionApprovalHandler(async (request) => {
    approvalRequests.push(request);
    return false;
  });

  try {
    const actions = [
      ['open_folder', { folder: 'C:\\Users\\Public' }],
      ['launch_application', { application: 'Notepad' }],
      ['interact_with_application', { action: 'type_text', text: 'test' }],
      ['open_url', { url: 'https://example.com' }],
    ];

    for (const [name, args] of actions) {
      const result = await executeTool(name, args);
      assert.match(result.error, /refusée/);
    }

    assert.deepEqual(approvalRequests.map(({ toolName }) => toolName), actions.map(([name]) => name));
  } finally {
    setMachineActionApprovalHandler(null);
  }
});

test('benign UI modes like start_ambience open without confirmation or approval handler', async () => {
  const notifications = [];
  let approvalCalled = false;
  setUiNotifier((event) => notifications.push(event));
  setMachineActionApprovalHandler(async () => {
    approvalCalled = true;
    return false;
  });

  try {
    const result = await executeTool('start_ambience', {});
    assert.equal(result.shown, true);
    assert.equal(approvalCalled, false);
    assert.equal(notifications[0]?.type, 'show_ambience');
  } finally {
    setUiNotifier(null);
    setMachineActionApprovalHandler(null);
  }
});

test('machine-control tools fail closed when no approval channel is available', async () => {
  setMachineActionApprovalHandler(null);
  const result = await executeTool('launch_application', { application: 'Notepad' });
  assert.match(result.error, /Confirmation indisponible/);
});

test('email sending requires a visible one-time approval', async () => {
  const requests = [];
  const previousApiKey = process.env.RESEND_API_KEY;
  const previousFromEmail = process.env.RESEND_FROM_EMAIL;
  process.env.RESEND_API_KEY = 'test-resend-key';
  process.env.RESEND_FROM_EMAIL = 'atlas@example.com';
  setMachineActionApprovalHandler(async (request) => {
    requests.push(request);
    return false;
  });

  try {
    const result = await executeTool('send_email', {
      to: 'user@example.com',
      subject: 'Test',
      text: 'Message',
    });
    assert.match(result.error, /refusée/);
    assert.equal(requests[0].toolName, 'send_email');
  } finally {
    setMachineActionApprovalHandler(null);
    if (previousApiKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = previousApiKey;
    if (previousFromEmail === undefined) delete process.env.RESEND_FROM_EMAIL;
    else process.env.RESEND_FROM_EMAIL = previousFromEmail;
  }
});

test('planner mutations require confirmation and remain unchanged when refused', async () => {
  const taskSnapshot = JSON.stringify(getTasks());
  const eventSnapshot = JSON.stringify(getEvents());
  const requests = [];
  setMachineActionApprovalHandler(async (request) => {
    requests.push(request);
    return false;
  });

  try {
    const taskResult = await executeTool('manage_tasks', {
      action: 'add',
      title: `Atlas finance confirmation test ${Date.now()}`,
    });
    const eventResult = await executeTool('manage_events', {
      action: 'create',
      title: 'Atlas finance confirmation test',
      startAt: '2030-01-01T10:00:00.000Z',
    });

    assert.match(taskResult.error, /refusée/);
    assert.match(eventResult.error, /refusée/);
    assert.equal(JSON.stringify(getTasks()), taskSnapshot);
    assert.equal(JSON.stringify(getEvents()), eventSnapshot);
    assert.deepEqual(requests.map(({ toolName }) => toolName), ['manage_tasks', 'manage_events']);
  } finally {
    setMachineActionApprovalHandler(null);
  }
});

test('selectOpenAIToolsForTurn trims tool payload for Groq while keeping matching domain tools', () => {
  const fullToolsJson = JSON.stringify(getOpenAITools());
  const currencyTools = selectOpenAIToolsForTurn('Convertis 100 euros en XAF');
  const chessTools = selectOpenAIToolsForTurn('Joue e4 aux échecs');

  assert.ok(currencyTools.length <= 14);
  assert.ok(currencyTools.some((tool) => tool.function.name === 'convert_currency'));
  assert.ok(currencyTools.some((tool) => tool.function.name === 'get_current_datetime'));
  assert.ok(chessTools.some((tool) => tool.function.name === 'chess_play_move'));
  assert.ok(JSON.stringify(currencyTools).length < fullToolsJson.length / 3);
});
