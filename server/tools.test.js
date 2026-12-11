import assert from 'node:assert/strict';
import test from 'node:test';

import { executeTool, getEvents, getTasks, setMachineActionApprovalHandler } from './tools.js';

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
      ['start_ambience', {}],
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
