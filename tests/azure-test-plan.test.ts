import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { runTestCase, runTestPlan, selectAttachments } from '../src/azure-test-plan';

const uuid = '11111111-1111-1111-1111-111111111111';
const attachment = (name: string) => ({
  rel: 'AttachedFile', url: `https://dev.azure.com/org/_apis/wit/attachments/${uuid}`, attributes: { name },
});

test('selects XLSX for matching basenames and keeps unrelated JSON workbooks', () => {
  const selected = selectAttachments([attachment('flow.json'), attachment('FLOW.xlsx'), attachment('other.json')]);
  assert.deepEqual(selected.map(item => item.name), ['FLOW.xlsx', 'other.json']);
  assert.throws(() => selectAttachments([attachment('flow.json'), attachment('FLOW.JSON')]), /Multiple json/);
  assert.throws(() => selectAttachments([]), /No .xlsx or .json/);
});

test('runs a case attachment without creating or updating Test Plans results', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'case-test-'));
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    calls.push(`${init?.method ?? 'GET'} ${url.pathname}`);
    if (url.pathname.endsWith('/wit/workitems/42')) return Response.json({
      fields: { 'System.WorkItemType': 'Test Case' }, relations: [attachment('flow.json')],
    });
    if (url.pathname.endsWith(`/wit/attachments/${uuid}`)) return new Response('workbook');
    throw new Error(`Unexpected request: ${url.pathname}`);
  });
  try {
    const options = {
      collection: 'https://dev.azure.com/org/', project: 'Project', token: 'test-token', caseId: 42,
      environment: 'local', output: directory, workspace: false,
    };
    const passed = await runTestCase(options, async file => {
      assert.equal(path.extname(file), '.json');
      return 1;
    });
    assert.equal(passed, false);
    assert.deepEqual(calls, [
      'GET /org/Project/_apis/wit/workitems/42',
      `GET /org/Project/_apis/wit/attachments/${uuid}`,
    ]);
  } finally { await rm(directory, { recursive: true }); }
});

test('case-only execution rejects non-test work items and missing attachments', async t => {
  let response = { fields: { 'System.WorkItemType': 'Bug' }, relations: [] };
  t.mock.method(globalThis, 'fetch', async (): Promise<Response> => Response.json(response));
  const options = {
    collection: 'https://dev.azure.com/org/', project: 'Project', token: 'test-token', caseId: 42,
    environment: 'local', output: 'unused', workspace: false,
  };
  await assert.rejects(runTestCase(options), /not a Test Case/);
  response = { fields: { 'System.WorkItemType': 'Test Case' }, relations: [] };
  await assert.rejects(runTestCase(options), /No .xlsx or .json/);
});

test('creates a manual run and reports one outcome for each selected test point', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'plan-test-'));
  const calls: { method: string; resource: string; body: unknown }[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    const resource = url.pathname;
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ method, resource, body });
    const json = (value: unknown) => Response.json(value);
    if (resource.endsWith('/points')) return json({ value: [
      { id: 11, testCase: { id: '1' } }, { id: 22, testCase: { id: '2' } },
    ] });
    if (resource.endsWith('/test/runs') && method === 'POST') return json({ id: 99 });
    if (resource.endsWith('/test/Runs/99/results') && method === 'GET') return json({ value: [
      { id: 101, testPoint: { id: '11' } }, { id: 102, testPoint: { id: '22' } },
    ] });
    if (resource.endsWith('/wit/workitems/1')) return json({ relations: [attachment('flow.json'), attachment('flow.xlsx')] });
    if (resource.endsWith('/wit/workitems/2')) return json({ relations: [attachment('flow.json')] });
    if (resource.includes('/wit/attachments/')) return new Response('workbook');
    if (method === 'PATCH') return json({});
    throw new Error(`Unexpected request: ${method} ${resource}`);
  });
  try {
    const executed: string[] = [];
    const passed = await runTestPlan({
      collection: 'https://dev.azure.com/org/', project: 'Project', token: 'test-token',
      plan: 1, suite: 2, cases: [1, 2], points: [11, 22], environment: 'local',
      output: directory, workspace: false, buildId: '5',
    }, async filename => {
      executed.push(path.extname(filename));
      return executed.length === 1 ? 0 : 1;
    });
    assert.equal(passed, false);
    assert.deepEqual(executed, ['.xlsx', '.json']);
    const created = calls.find(call => call.method === 'POST');
    assert.deepEqual(created?.body, {
      name: 'Playwright workbook - pipeline 5', automated: false, plan: { id: '1' }, pointIds: [11, 22],
    });
    const updates = calls.filter(call => call.method === 'PATCH');
    assert.deepEqual(updates.map(call => call.body), [
      [{ id: 101, state: 'Completed', outcome: 'Passed', comment: 'Playwright pipeline 5. See pipeline artifacts for the full report.' }],
      [{ id: 102, state: 'Completed', outcome: 'Failed', comment: 'Playwright pipeline 5. See pipeline artifacts for the full report.' }],
      { state: 'Completed' },
    ]);
  } finally { await rm(directory, { recursive: true }); }
});

test('rejects mismatched test points before creating a run', async t => {
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async (): Promise<Response> => {
    requests++;
    return Response.json({ value: [{ id: 11, testCase: { id: '999' } }] });
  });
  await assert.rejects(runTestPlan({
    collection: 'https://dev.azure.com/org/', project: 'Project', token: 'test-token',
    plan: 1, suite: 2, cases: [1], points: [11], environment: 'local',
    output: 'unused', workspace: false, buildId: '5',
  }), /exactly one selected test point/);
  assert.equal(requests, 1);
});

test('discovers every direct case across suite pages when case IDs are omitted', async t => {
  const updates: unknown[] = [];
  const suiteQueries: URLSearchParams[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    const resource = url.pathname;
    if (resource.endsWith('/TestCase')) {
      suiteQueries.push(url.searchParams);
      if (!url.searchParams.has('continuationToken')) {
        return Response.json({ value: [{ workItem: { id: 1 } }] }, { headers: { 'x-ms-continuationtoken': 'next page' } });
      }
      return Response.json({ value: [{ workItem: { id: 2 } }] });
    }
    if (resource.endsWith('/points')) return Response.json({ value: [
      { id: 11, testCase: { id: '1' } }, { id: 22, testCase: { id: '2' } },
    ] });
    if (resource.endsWith('/test/runs')) return Response.json({ id: 99 });
    if (resource.endsWith('/results') && init?.method === 'GET') return Response.json({ value: [
      { id: 101, testPoint: { id: '11' } }, { id: 102, testPoint: { id: '22' } },
    ] });
    if (resource.includes('/wit/workitems/')) return Response.json({ relations: [] });
    if (init?.method === 'PATCH') {
      updates.push(JSON.parse(String(init.body)));
      return Response.json({});
    }
    throw new Error(`Unexpected request: ${resource}`);
  });
  const passed = await runTestPlan({
    collection: 'https://dev.azure.com/org/', project: 'Project', token: 'test-token',
    plan: 1, suite: 2, points: [11, 22], environment: 'local',
    output: 'unused', workspace: false, buildId: '5',
  });
  assert.equal(passed, false);
  assert.equal(suiteQueries.length, 2);
  assert.equal(suiteQueries[0]?.get('isRecursive'), 'false');
  assert.equal(suiteQueries[1]?.get('continuationToken'), 'next page');
  assert.deepEqual(updates.map(update => Array.isArray(update) ? update[0].id : update), [
    101, 102, { state: 'Completed' },
  ]);
});

test('does not silently omit suite cases without selected points', async t => {
  let created = false;
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const resource = new URL(String(input)).pathname;
    if (resource.endsWith('/TestCase')) return Response.json({ value: [
      { workItem: { id: 1 } }, { workItem: { id: 2 } },
    ] });
    if (resource.endsWith('/points')) return Response.json({ value: [{ id: 11, testCase: { id: '1' } }] });
    if (init?.method === 'POST') created = true;
    throw new Error(`Unexpected request: ${resource}`);
  });
  await assert.rejects(runTestPlan({
    collection: 'https://dev.azure.com/org/', project: 'Project', token: 'test-token',
    plan: 1, suite: 2, points: [11], environment: 'local', output: 'unused', workspace: false, buildId: '5',
  }), /exactly one selected test point/);
  assert.equal(created, false);
});

test('rejects an empty suite before creating a run', async t => {
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async (): Promise<Response> => {
    requests++;
    return Response.json({ value: [] });
  });
  await assert.rejects(runTestPlan({
    collection: 'https://dev.azure.com/org/', project: 'Project', token: 'test-token',
    plan: 1, suite: 2, points: [11], environment: 'local', output: 'unused', workspace: false, buildId: '5',
  }), /no direct test cases/);
  assert.equal(requests, 1);
});

test('marks a case blocked when its workbook is missing', async t => {
  const updates: unknown[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const resource = new URL(String(input)).pathname;
    if (resource.endsWith('/points')) return Response.json({ value: [{ id: 11, testCase: { id: '1' } }] });
    if (resource.endsWith('/test/runs')) return Response.json({ id: 99 });
    if (resource.endsWith('/results') && init?.method === 'GET') return Response.json({ value: [{ id: 101, testPoint: { id: '11' } }] });
    if (resource.endsWith('/wit/workitems/1')) return Response.json({ relations: [] });
    if (init?.method === 'PATCH') {
      updates.push(JSON.parse(String(init.body)));
      return Response.json({});
    }
    throw new Error(`Unexpected request: ${resource}`);
  });
  const passed = await runTestPlan({
    collection: 'https://dev.azure.com/org/', project: 'Project', token: 'test-token',
    plan: 1, suite: 2, cases: [1], points: [11], environment: 'local',
    output: 'unused', workspace: false, buildId: '5',
  });
  assert.equal(passed, false);
  assert.deepEqual(updates, [
    [{ id: 101, state: 'Completed', outcome: 'Blocked', comment: 'Playwright pipeline 5 could not complete. See pipeline log.' }],
    { state: 'Completed' },
  ]);
});

test('aborts the run if reporting a result fails', async t => {
  const updates: unknown[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const resource = new URL(String(input)).pathname;
    if (resource.endsWith('/points')) return Response.json({ value: [{ id: 11, testCase: { id: '1' } }] });
    if (resource.endsWith('/test/runs')) return Response.json({ id: 99 });
    if (resource.endsWith('/results') && init?.method === 'GET') return Response.json({ value: [{ id: 101, testPoint: { id: '11' } }] });
    if (resource.endsWith('/wit/workitems/1')) return Response.json({ relations: [] });
    if (init?.method === 'PATCH') {
      updates.push(JSON.parse(String(init.body)));
      return resource.endsWith('/results') ? new Response(null, { status: 403 }) : Response.json({});
    }
    throw new Error(`Unexpected request: ${resource}`);
  });
  await assert.rejects(runTestPlan({
    collection: 'https://dev.azure.com/org/', project: 'Project', token: 'test-token',
    plan: 1, suite: 2, cases: [1], points: [11], environment: 'local',
    output: 'unused', workspace: false, buildId: '5',
  }), /HTTP 403/);
  assert.deepEqual(updates[1], { state: 'Aborted' });
});
