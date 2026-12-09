import { expect, test } from '@playwright/test';
import type { Locator, Page, TestInfo } from '@playwright/test';
import path from 'node:path';
import type { ExecutionPlan, ScenarioDefinition, ScenarioResult, StepDefinition, StepResult } from './model';
import { assertHttpUrl, interpolate, textPattern } from './workbook';

export function redactSecrets(plan: ExecutionPlan): (text: string) => string {
  const values = [...JSON.stringify(plan).matchAll(/\$\{env:([^}]+)\}/g)]
    .map(match => process.env[match[1]!])
    .filter((value): value is string => Boolean(value))
    .flatMap(value => [value, encodeURIComponent(value)])
    .sort((a, b) => b.length - a.length);
  return text => values.reduce((result, value) => result.split(value).join('[REDACTED]'), text);
}

export function locatorFor(page: Page, plan: ExecutionPlan, name: string): Locator {
  const element = plan.elements[name];
  if (!element) throw new Error(`Unknown element "${name}".`);
  const scope = element.frame ? page.frameLocator(element.frame) : page;
  switch (element.type) {
    case 'Role': return scope.getByRole(element.role as Parameters<Page['getByRole']>[0], { name: element.locator, exact: true });
    case 'Label': return scope.getByLabel(element.locator, { exact: true });
    case 'TestId': return scope.getByTestId(element.locator);
    case 'Placeholder': return scope.getByPlaceholder(element.locator, { exact: true });
    case 'Text': return scope.getByText(element.locator, { exact: true });
    case 'Id': return scope.locator(`[id=${JSON.stringify(element.locator)}]`);
    case 'Css': return scope.locator(element.locator);
  }
}

async function perform(page: Page, plan: ExecutionPlan, scenario: ScenarioDefinition, step: StepDefinition): Promise<void> {
  const context = { data: scenario.data, variables: plan.variables, secrets: true };
  const value = interpolate(step.value, context);
  const expected = interpolate(step.expected, context);
  const timeout = step.timeoutMs;
  const target = () => locatorFor(page, plan, step.target);
  switch (step.action) {
    case 'Navigate': {
      const url = interpolate(plan.variables[step.target]!, context);
      assertHttpUrl(url, `Steps row ${step.row} Navigate`);
      const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout });
      if (response && response.status() >= 400) throw new Error(`Navigation returned HTTP ${response.status()}.`);
      return;
    }
    case 'Click': await target().click({ timeout }); return;
    case 'Fill': await target().fill(value, { timeout }); return;
    case 'SelectOption': await target().selectOption({ label: value }, { timeout }); return;
    case 'Check': await target().check({ timeout }); return;
    case 'Uncheck': await target().uncheck({ timeout }); return;
    case 'PressKey': await target().press(value, { timeout }); return;
    case 'Hover': await target().hover({ timeout }); return;
    case 'Focus': await target().focus({ timeout }); return;
    case 'ScrollIntoView': await target().scrollIntoViewIfNeeded({ timeout }); return;
    case 'AssertVisible': await expect(target()).toBeVisible({ timeout }); return;
    case 'AssertText': await expect(target()).toHaveText(expected, { timeout, useInnerText: true }); return;
    case 'AssertTextMatches': await expect(target()).toHaveText(textPattern(expected, `Steps row ${step.row}`), { timeout, useInnerText: true }); return;
    case 'AssertValue': await expect(target()).toHaveValue(expected, { timeout }); return;
    case 'AssertUrl': await expect(page).toHaveURL(expected, { timeout }); return;
    case 'Screenshot': return;
  }
}

export function initialStep(step: StepDefinition, status: StepResult['status']): StepResult {
  return { row: step.row, number: step.number, description: step.description, action: step.action, target: step.target, status, durationMs: 0 };
}

export async function executeScenario(
  page: Page, plan: ExecutionPlan, scenario: ScenarioDefinition, info: TestInfo,
): Promise<void> {
  const redact = redactSecrets(plan);
  const result: ScenarioResult = {
    id: scenario.id, name: scenario.name, dataset: scenario.dataset, status: 'Passed',
    steps: scenario.steps.map(step => initialStep(step, step.enabled ? 'Blocked' : 'Skipped')),
  };
  const masks = new Set(Object.values(plan.elements).filter(element => element.mask).map(element => element.name));
  for (const step of scenario.steps) {
    const symbolic = interpolate(`${step.value} ${step.expected}`, { data: scenario.data, variables: plan.variables, secrets: false });
    if (symbolic.includes('${env:') && plan.elements[step.target]) masks.add(step.target);
  }
  try {
    for (let index = 0; index < scenario.steps.length; index++) {
      const step = scenario.steps[index]!;
      const record = result.steps[index]!;
      if (!step.enabled) continue;
      const started = Date.now();
      await test.step(`${step.number}. ${step.description}`, async () => {
        let failure: string | undefined;
        try {
          await perform(page, plan, scenario, step);
        } catch (error) {
          failure = redact(error instanceof Error ? error.message : String(error));
        }
        if (failure || step.screenshot === 'After' || step.action === 'Screenshot') {
          try {
            const filename = info.outputPath(`step-${step.number}${failure ? '-failed' : ''}.png`);
            await page.screenshot({
              path: filename, fullPage: true, timeout: 10000,
              mask: [...masks].map(name => locatorFor(page, plan, name)),
            });
            record.screenshot = path.relative(process.env.RUNNER_OUTPUT!, filename).split(path.sep).join('/');
            await info.attach(`Step ${step.number}${failure ? ' - failed' : ''}`, { path: filename, contentType: 'image/png' });
          } catch (error) {
            const message = redact(error instanceof Error ? error.message : String(error));
            failure = [failure, `Screenshot capture failed: ${message}`].filter(Boolean).join('\n');
          }
        }
        record.durationMs = Date.now() - started;
        if (failure) {
          record.status = 'Failed';
          record.error = failure;
          result.status = 'Failed';
          result.error = failure;
          throw new Error(failure);
        }
        record.status = 'Passed';
      });
    }
    if (result.steps.every(step => step.status === 'Skipped')) result.status = 'Skipped';
  } finally {
    await info.attach('scenario-result', { body: Buffer.from(JSON.stringify(result)), contentType: 'application/json' });
  }
}
