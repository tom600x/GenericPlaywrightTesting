import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { writeReports } from '../src/reports';
import { buildPlan, readDocument, writeDocument } from '../src/workbook';
import { sampleDocument } from './fixtures';
import { redactSecrets } from '../src/executor';

test('template creates an empty workbook without overwriting existing files', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'workbook-template-'));
  try {
    const filename = path.join(directory, 'template.xlsx');
    const cli = path.resolve(__dirname, '..', 'src', 'cli.js');
    const created = spawnSync(process.execPath, [cli, 'template', filename], { encoding: 'utf8' });
    assert.equal(created.status, 0, created.stderr);
    const document = await readDocument(filename);
    assert.deepEqual(document.Settings.map(row => [row.Key, row.Value]), [
      ['SchemaVersion', '1'], ['DefaultTimeoutMs', '10000'],
    ]);
    for (const sheet of ['Steps', 'Scenarios', 'Elements', 'Data', 'Environments'] as const) {
      assert.equal(document[sheet].length, 0);
    }
    const original = await readFile(filename);
    const repeated = spawnSync(process.execPath, [cli, 'template', filename], { encoding: 'utf8' });
    assert.notEqual(repeated.status, 0);
    assert.match(repeated.stderr, /Refusing to overwrite/);
    assert.deepEqual(await readFile(filename), original);
  } finally { await rm(directory, { recursive: true }); }
});

test('workbook round-trip preserves textual dates, zeros and blank Fill values', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'workbook-roundtrip-'));
  try {
    const document = sampleDocument();
    document.Data.push({ Dataset: 'standard', Key: 'Code', Value: '00123' });
    document.Steps[2]!.Value = '';
    const filename = path.join(directory, 'test.xlsx');
    await writeDocument(document, filename);
    const loaded = await readDocument(filename);
    assert.equal(loaded.Steps.length, 10);
    const plan = buildPlan(loaded, filename, 'local');
    assert.equal(plan.scenarios[0]!.data.Date, '1/1/2026');
    assert.equal(plan.scenarios[0]!.data.Code, '00123');
    assert.equal(plan.scenarios[0]!.steps[2]!.value, '');
    assert.ok(plan.scenarios[0]!.steps.length === 10);
  } finally { await rm(directory, { recursive: true }); }
});
test('rejects formula and native date cells with exact workbook location', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'workbook-invalid-'));
  try {
    const filename = path.join(directory, 'test.xlsx');
    await writeDocument(sampleDocument(), filename);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(filename);
    workbook.getWorksheet('Steps')!.getCell('F4').value = { formula: '1+1', result: 2 };
    await workbook.xlsx.writeFile(filename);
    await assert.rejects(readDocument(filename), /Steps row 4, Value: formulas/);
    workbook.getWorksheet('Steps')!.getCell('F4').value = new Date();
    workbook.getWorksheet('Steps')!.getCell('F4').numFmt = 'mm/dd/yyyy';
    await workbook.xlsx.writeFile(filename);
    await assert.rejects(readDocument(filename), /Steps row 4, Value: store dates as Text/);
  } finally { await rm(directory, { recursive: true }); }
});

test('rejects Excel hyperlinks and identifies how to correct them', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'workbook-hyperlink-'));
  try {
    const filename = path.join(directory, 'test.xlsx');
    await writeDocument(sampleDocument(), filename);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(filename);
    workbook.getWorksheet('Environments')!.getCell('C2').value = {
      text: 'Example', hyperlink: 'https://example.test/',
    };
    await workbook.xlsx.writeFile(filename);
    await assert.rejects(readDocument(filename), /Environments row 2, Value: hyperlinks are unsupported; remove the hyperlink/);
  } finally { await rm(directory, { recursive: true }); }
});
test('preserves iframe scopes and reads original workbooks without the optional Frame header', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'workbook-frames-'));
  try {
    const document = sampleDocument();
    document.Elements[0]!.Frame = 'iframe#chatbot';
    const filename = path.join(directory, 'frames.xlsx');
    await writeDocument(document, filename);
    const plan = buildPlan(await readDocument(filename), filename, 'local');
    assert.equal(plan.elements.DateField!.frame, 'iframe#chatbot');
    assert.equal(plan.elements.CountyField!.frame, '');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(filename);
    workbook.getWorksheet('Elements')!.spliceColumns(6, 1);
    await workbook.xlsx.writeFile(filename);
    const legacy = buildPlan(await readDocument(filename), filename, 'local');
    assert.equal(legacy.elements.DateField!.frame, '');
  } finally { await rm(directory, { recursive: true }); }
});
test('reports every row, escapes HTML, and links screenshots from Excel', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'workbook-report-'));
  try {
    const plan = buildPlan(sampleDocument(), 'test.xlsx', 'local');
    await writeReports(directory, plan, [{
      id: 'scenario-1', name: '<script>bad()</script>', dataset: 'standard', status: 'Failed',
      steps: [
        { row: 2, number: 1, description: 'Open', action: 'Navigate', target: 'Home', status: 'Failed', durationMs: 20, error: 'a < b', screenshot: 'evidence/test.png' },
        { row: 3, number: 2, description: 'Check', action: 'AssertText', target: 'Field', status: 'Blocked', durationMs: 0 },
      ],
    }], 'failed', []);
    const content = await readFile(path.join(directory, 'index.html'), 'utf8');
    assert.ok(!content.includes('<script>bad()'));
    assert.ok(content.includes('&lt;script&gt;'));
    const results = JSON.parse(await readFile(path.join(directory, 'results.json'), 'utf8')) as { totals: { Failed: number; Blocked: number } };
    assert.equal(results.totals.Failed, 1);
    assert.equal(results.totals.Blocked, 1);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(path.join(directory, 'results.xlsx'));
    assert.deepEqual(workbook.getWorksheet('Steps')!.getCell('J2').value, { text: 'Open screenshot', hyperlink: 'evidence/test.png' });
  } finally { await rm(directory, { recursive: true }); }
});
test('redacts referenced secret values from errors', () => {
  process.env.RUNNER_REPORT_SECRET = 'test-secret&123';
  try {
    const input = sampleDocument();
    input.Steps[2]!.Value = '${env:RUNNER_REPORT_SECRET}';
    const plan = buildPlan(input, 'test.xlsx', 'local');
    const redact = redactSecrets(plan);
    assert.equal(redact('value test-secret&123 and test-secret%26123'), 'value [REDACTED] and [REDACTED]');
  } finally { delete process.env.RUNNER_REPORT_SECRET; }
});
