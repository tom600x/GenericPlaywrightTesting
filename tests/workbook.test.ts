import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyDocument } from '../src/model';
import { buildPlan, interpolate, parseDocument } from '../src/workbook';

function document() {
  const input = emptyDocument();
  input.Settings = [{ Key: 'SchemaVersion', Value: '1' }];
  input.Environments = [{ Environment: 'local', Key: 'Home', Value: 'http://localhost:3000' }];
  input.Scenarios = [{ Scenario: 'Example' }];
  input.Steps = [{ Scenario: 'Example', Step: '1', Description: 'Open', Action: 'Navigate', Target: 'Home' }];
  return input;
}
test('validates and expands datasets with physical row numbers', () => {
  const input = document();
  input.Steps.unshift({});
  input.Scenarios[0]!.Datasets = 'first,second';
  input.Data = [{ Dataset: 'first', Key: 'Name', Value: '001' }, { Dataset: 'second', Key: 'Name', Value: '002' }];
  const plan = buildPlan(input, 'input.xlsx', 'local');
  assert.equal(plan.scenarios.length, 2);
  assert.equal(plan.scenarios[0]!.steps[0]!.row, 3);
  assert.equal(plan.scenarios[0]!.data.Name, '001');
});
test('rejects duplicate steps, unknown actions, missing locators, and unsupported schema', () => {
  let input = document();
  input.Steps.push({ ...input.Steps[0]! });
  assert.throws(() => buildPlan(input, 'x.xlsx', 'local'), /duplicate Step/);
  input = document();
  input.Steps[0]!.Action = 'ExecuteScript';
  assert.throws(() => buildPlan(input, 'x.xlsx', 'local'), /unknown Action/);
  input.Steps[0]!.Action = 'Click';
  assert.throws(() => buildPlan(input, 'x.xlsx', 'local'), /unknown element/);
  input = document();
  input.Settings[0]!.Value = '2';
  assert.throws(() => buildPlan(input, 'x.xlsx', 'local'), /SchemaVersion/);
});
test('resolves variables without persisting secret values and rejects cycles', () => {
  process.env.RUNNER_TEST_SECRET = 'private-test-value';
  try {
    const context = { data: { User: '${env:RUNNER_TEST_SECRET}' }, variables: {}, secrets: false };
    assert.equal(interpolate('${data:User}', context), '${env:RUNNER_TEST_SECRET}');
    assert.equal(interpolate('${data:User}', { ...context, secrets: true }), 'private-test-value');
    assert.throws(() => interpolate('${var:missing}', context), /Unknown var/);
    assert.throws(() => interpolate('${data:a}', { ...context, data: { a: '${data:a}' } }), /cyclic/);
  } finally { delete process.env.RUNNER_TEST_SECRET; }
});
test('rejects unknown JSON fields and numeric cells in authoring JSON', () => {
  assert.throws(() => parseDocument({ ...document(), Extra: [] }), /Unknown worksheet/);
  const input = document();
  input.Steps[0]!.Actoin = 'Click';
  assert.throws(() => parseDocument(input), /unknown column/);
  assert.throws(() => parseDocument({ ...document(), Steps: [{ Step: 1 }] }), /use a string/);
});
test('rejects unsupported navigation schemes and invalid flags', () => {
  const input = document();
  input.Environments[0]!.Value = 'file:///private.txt';
  assert.throws(() => buildPlan(input, 'x.xlsx', 'local'), /http/);
  input.Environments[0]!.Value = 'http://localhost:3000';
  input.Scenarios[0]!.Enabled = 'sometimes';
  assert.throws(() => buildPlan(input, 'x.xlsx', 'local'), /true or false/);
});
test('validates interpolated text patterns and rejects blank or malformed expressions', () => {
  const input = document();
  input.Elements = [{ Name: 'Jobs', LocatorType: 'Id', Locator: 'jobs' }];
  input.Environments.push({ Environment: 'local', Key: 'Pattern', Value: '^Number of Jobs Available: [0-9]+$' });
  input.Steps.push({
    Scenario: 'Example', Step: '2', Description: 'Check dynamic count',
    Action: 'AssertTextMatches', Target: 'Jobs', Expected: '${var:Pattern}',
  });
  assert.equal(buildPlan(input, 'x.xlsx', 'local').scenarios[0]!.steps[1]!.action, 'AssertTextMatches');
  input.Environments[1]!.Value = '[';
  assert.throws(() => buildPlan(input, 'x.xlsx', 'local'), /Steps row 3: Expected is not a valid regular expression/);
  input.Environments[1]!.Value = ' ';
  assert.throws(() => buildPlan(input, 'x.xlsx', 'local'), /Steps row 3: Expected regular expression is required/);
  input.Steps[1]!.Expected = '';
  assert.throws(() => buildPlan(input, 'x.xlsx', 'local'), /Expected regular expression is required/);
});
