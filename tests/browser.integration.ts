import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { stripVTControlCharacters } from 'node:util';
import { demoHtml, sampleDocument } from './fixtures';
import { writeDocument } from '../src/workbook';
import type { Row, ScenarioResult } from '../src/model';

test('real Excel execution covers actions, screenshots, failure blocking and independent scenarios', { timeout: 120000 }, async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'workbook-browser-'));
  const html = demoHtml.replace('</form>', `
    <label for="choice">Choice</label><select id="choice"><option value="one">First</option><option value="two">Second</option></select>
    <label>Consent<input type="checkbox" onchange="document.getElementById('consent-state').textContent=this.checked?'checked':'unchecked'"></label>
    <p id="consent-state">unchecked</p></form>
    <label>Frame message<input></label>
    <iframe id="chat-frame" title="Test chatbot" src="/frame"></iframe>`);
  const frameHtml = `<!doctype html><html lang="en"><body>
    <label>Frame message<input oninput="document.getElementById('jobs').textContent=this.value"></label><button onclick="document.getElementById('sent').textContent='Frame message sent'">Send</button>
    <p id="jobs"></p>
    <p id="sent"></p><div id="address"><span id="officeName">First office</span></div>
    <div id="address"><span id="officeName">Impossible</span></div></body></html>`;
  const server = createServer((request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html' });
    response.end(request.url === '/frame' ? frameHtml : html);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const url = `http://127.0.0.1:${address.port}/`;
    const document = sampleDocument(url);
    const jobsPattern = '^Number of Jobs Available: (?:\\d+|\\d{1,3}(?:,\\d{3})+)$';
    document.Elements.push(
      { Name: 'Choice', LocatorType: 'Label', Locator: 'Choice' },
      { Name: 'Consent', LocatorType: 'Label', Locator: 'Consent' },
      { Name: 'ConsentState', LocatorType: 'Id', Locator: 'consent-state' },
      { Name: 'Title', LocatorType: 'Text', Locator: 'Policy clarification' },
      { Name: 'QuestionCss', LocatorType: 'Css', Locator: 'textarea[name="question"]' },
      { Name: 'FrameMessage', LocatorType: 'Label', Locator: 'Frame message', Frame: 'iframe#chat-frame', Mask: 'true' },
      { Name: 'FrameSend', LocatorType: 'Role', Role: 'button', Locator: 'Send', Frame: 'iframe#chat-frame' },
      { Name: 'FrameSent', LocatorType: 'Id', Locator: 'sent', Frame: 'iframe#chat-frame' },
      { Name: 'FirstOffice', LocatorType: 'Css', Locator: ":nth-match([id='address'], 1) [id='officeName']", Frame: 'iframe#chat-frame' },
      { Name: 'FrameJobs', LocatorType: 'Id', Locator: 'jobs', Frame: 'iframe#chat-frame' },
    );
    const extra: Row[] = [
      { Action: 'SelectOption', Target: 'Choice', Value: 'Second' },
      { Action: 'AssertValue', Target: 'Choice', Expected: 'two' },
      { Action: 'Check', Target: 'Consent' },
      { Action: 'AssertText', Target: 'ConsentState', Expected: 'checked' },
      { Action: 'Uncheck', Target: 'Consent' },
      { Action: 'AssertText', Target: 'ConsentState', Expected: 'unchecked' },
      { Action: 'Focus', Target: 'QuestionCss' },
      { Action: 'PressKey', Target: 'QuestionField', Value: 'End' },
      { Action: 'PressKey', Target: 'QuestionField', Value: '!' },
      { Action: 'AssertValue', Target: 'QuestionField', Expected: 'Test 123!' },
      { Action: 'Hover', Target: 'Title' },
      { Action: 'ScrollIntoView', Target: 'SubmitButton' },
      { Action: 'AssertUrl', Expected: url },
      { Action: 'Screenshot' },
      { Action: 'Fill', Target: 'FrameMessage', Value: 'Inside frame only' },
      { Action: 'AssertValue', Target: 'FrameMessage', Expected: 'Inside frame only' },
      { Action: 'Click', Target: 'FrameSend' },
      { Action: 'AssertText', Target: 'FrameSent', Expected: 'Frame message sent' },
      { Action: 'AssertText', Target: 'FirstOffice', Expected: 'First office' },
    ];
    for (const count of ['0', '644', '987', '1,234', '1234567']) {
      extra.push(
        { Action: 'Fill', Target: 'FrameMessage', Value: `Number of Jobs Available: ${count}` },
        { Action: 'AssertTextMatches', Target: 'FrameJobs', Expected: jobsPattern },
      );
    }
    document.Steps.push(...extra.map((step, index) => ({
      Scenario: 'PolicyClarification', Step: String(index + 11), Description: `Exercise ${step.Action}`,
      Screenshot: 'After', ...step,
    })));
    document.Scenarios.push(
      { Scenario: 'Failure', Enabled: 'true' },
      { Scenario: 'Disabled', Enabled: 'false' },
      { Scenario: 'Continues', Enabled: 'true' },
    );
    document.Steps.push(
      { Scenario: 'Failure', Step: '1', Description: 'Open', Action: 'Navigate', Target: 'PolicyFormUrl' },
      { Scenario: 'Failure', Step: '2', Description: 'Do not accept expected office on a later card', Action: 'AssertText', Target: 'FirstOffice', Expected: 'Impossible', TimeoutMs: '250', Screenshot: 'None' },
      { Scenario: 'Failure', Step: '3', Description: 'Must not run', Action: 'Click', Target: 'SubmitButton' },
      { Scenario: 'Failure', Step: '4', Description: 'Disabled row', Action: 'Screenshot', Enabled: 'false' },
      { Scenario: 'Disabled', Step: '1', Description: 'Skipped scenario', Action: 'Screenshot' },
      { Scenario: 'Continues', Step: '1', Description: 'Open independently', Action: 'Navigate', Target: 'PolicyFormUrl' },
      { Scenario: 'Continues', Step: '2', Description: 'Confirm isolated context', Action: 'AssertValue', Target: 'QuestionField', Expected: '' },
    );
    const invalidCounts = ['-1', 'N/A', '1.5', '12,34', '644 extra', ''];
    for (const [index, count] of invalidCounts.entries()) {
      const name = `InvalidJobs${index}`;
      document.Scenarios.push({ Scenario: name });
      document.Steps.push(
        { Scenario: name, Step: '1', Description: 'Open fixture', Action: 'Navigate', Target: 'PolicyFormUrl', Screenshot: 'None' },
        { Scenario: name, Step: '2', Description: 'Set invalid job count', Action: 'Fill', Target: 'FrameMessage', Value: `Number of Jobs Available: ${count}`, Screenshot: 'None' },
        { Scenario: name, Step: '3', Description: 'Reject invalid job count', Action: 'AssertTextMatches', Target: 'FrameJobs', Expected: jobsPattern, TimeoutMs: '250' },
      );
    }
    const filename = path.join(directory, 'input.xlsx');
    await writeDocument(document, filename);
    const { code, log } = await new Promise<{ code: number | null; log: string }>((resolve, reject) => {
      const child = spawn(process.execPath, [
        path.resolve(__dirname, '..', 'src', 'cli.js'), 'run', filename, '--output', path.join(directory, 'runs'),
      ], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, FORCE_COLOR: '0' } });
      let log = '';
      child.stdout.on('data', data => { log += String(data); });
      child.stderr.on('data', data => { log += String(data); });
      child.once('error', reject);
      child.once('exit', code => resolve({ code, log }));
    });
    assert.equal(code, 1, log);
    const entries = await readdir(path.join(directory, 'runs'));
    assert.equal(entries.length, 1);
    const output = path.join(directory, 'runs', entries[0]!);
    const report = JSON.parse(await readFile(path.join(output, 'results.json'), 'utf8')) as {
      outcome: string; scenarios: ScenarioResult[];
    };
    assert.equal(report.outcome, 'failed');
    assert.deepEqual(report.scenarios.map(scenario => scenario.status), [
      'Passed', 'Failed', 'Skipped', 'Passed', ...invalidCounts.map(() => 'Failed'),
    ], log);
    const passed = report.scenarios[0]!;
    assert.equal(passed.steps.length, 39);
    for (const step of passed.steps) {
      assert.equal(step.status, 'Passed', log);
      assert.ok(step.screenshot);
      assert.ok((await stat(path.join(output, step.screenshot))).size > 1000);
    }
    const failed = report.scenarios[1]!;
    assert.deepEqual(failed.steps.map(step => step.status), ['Passed', 'Failed', 'Blocked', 'Skipped']);
    assert.ok(failed.steps[1]!.screenshot, 'Failures capture evidence even when regular screenshots are off');
    const failure = stripVTControlCharacters(failed.steps[1]!.error!);
    assert.match(failure, /Expected: "Impossible"/);
    assert.match(failure, /Received: "First office"/);
    for (const scenario of report.scenarios.slice(4)) {
      assert.deepEqual(scenario.steps.map(step => step.status), ['Passed', 'Passed', 'Failed']);
      assert.match(stripVTControlCharacters(scenario.steps[2]!.error!), /toHaveText/);
    }
    const junit = await readFile(path.join(output, 'junit.xml'), 'utf8');
    assert.match(junit, new RegExp(`failures="${invalidCounts.length + 1}"`));
    assert.match(junit, /skipped="1"/);
    const workbook = await readFile(filename);
    assert.ok(workbook.length > 1000);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await rm(directory, { recursive: true });
  }
});
