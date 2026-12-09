import { test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { ExecutionPlan } from './model';
import { executeScenario } from './executor';

const plan = JSON.parse(readFileSync(process.env.RUNNER_PLAN!, 'utf8')) as ExecutionPlan;
for (const scenario of plan.scenarios) {
  test(`${scenario.id}: ${scenario.name}${scenario.dataset ? ` [${scenario.dataset}]` : ''}`, {
    annotation: { type: 'scenario-id', description: scenario.id },
    tag: scenario.tags.map(tag => `@${tag.replace(/[^a-zA-Z0-9_-]/g, '-')}`),
  }, async ({ page }, info) => {
    test.skip(!scenario.enabled || scenario.steps.every(step => !step.enabled), 'Disabled in workbook');
    test.setTimeout(30000 + scenario.steps.reduce((sum, step) => sum + (step.enabled ? step.timeoutMs + 15000 : 0), 0));
    await executeScenario(page, plan, scenario, info);
  });
}
