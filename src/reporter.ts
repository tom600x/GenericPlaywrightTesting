import type { FullResult, Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import type { ExecutionPlan, ScenarioResult } from './model';
import { initialStep, redactSecrets } from './executor';
import { writeReports } from './reports';

export default class WorkbookReporter implements Reporter {
  private readonly plan = JSON.parse(readFileSync(process.env.RUNNER_PLAN!, 'utf8')) as ExecutionPlan;
  private readonly results = new Map<string, ScenarioResult>();
  private readonly errors: string[] = [];
  private readonly redact = redactSecrets(this.plan);

  onError(error: { message?: string }): void {
    this.errors.push(this.redact(error.message ?? 'Unknown Playwright error.'));
  }

  async onTestEnd(test: TestCase, result: TestResult): Promise<void> {
    const id = test.annotations.find(annotation => annotation.type === 'scenario-id')?.description;
    const scenario = this.plan.scenarios.find(scenario => scenario.id === id);
    if (!scenario) throw new Error(`Missing scenario mapping for ${test.title}.`);
    const attachment = result.attachments.find(item => item.name === 'scenario-result');
    let record: ScenarioResult;
    if (attachment) {
      const content = attachment.body ?? (attachment.path ? await readFile(attachment.path) : undefined);
      if (!content) throw new Error(`Scenario result attachment is empty: ${id}.`);
      record = JSON.parse(content.toString()) as ScenarioResult;
    } else {
      record = {
        id: scenario.id, name: scenario.name, dataset: scenario.dataset,
        status: result.status === 'skipped' ? 'Skipped' : 'Failed',
        steps: scenario.steps.map(step => initialStep(step, result.status === 'skipped' || !step.enabled ? 'Skipped' : 'Blocked')),
      };
    }
    if (!['passed', 'skipped'].includes(result.status)) {
      record.status = 'Failed';
      record.error = this.redact(result.errors.map(error => error.message ?? error.value ?? 'Unknown test error').join('\n'));
    }
    this.results.set(scenario.id, record);
  }

  async onEnd(result: FullResult): Promise<void> {
    const scenarios = this.plan.scenarios.map(scenario => this.results.get(scenario.id) ?? {
      id: scenario.id, name: scenario.name, dataset: scenario.dataset,
      status: scenario.enabled ? 'Blocked' as const : 'Skipped' as const,
      error: scenario.enabled ? 'Scenario did not execute. See run errors and Playwright report.' : undefined,
      steps: scenario.steps.map(step => initialStep(step, scenario.enabled && step.enabled ? 'Blocked' : 'Skipped')),
    });
    await writeReports(process.env.RUNNER_OUTPUT!, this.plan, scenarios, result.status, this.errors);
  }
}
