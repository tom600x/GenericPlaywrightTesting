import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import type { ExecutionPlan } from './model';

export async function runPlan(plan: ExecutionPlan, options: {
  output: string; headed?: boolean; trace?: boolean; workspace?: boolean;
}): Promise<{ code: number; output: string }> {
  if (options.workspace && !process.env.PLAYWRIGHT_SERVICE_URL) {
    throw new Error('Set PLAYWRIGHT_SERVICE_URL to your Playwright Workspaces browser endpoint to use --workspace.');
  }
  if (!plan.scenarios.some(scenario => scenario.enabled && scenario.steps.some(step => step.enabled))) {
    throw new Error('No enabled steps selected; refusing to report an empty run as successful.');
  }
  const root = path.resolve(options.output);
  await mkdir(root, { recursive: true });
  const output = await mkdtemp(path.join(root, `run-${new Date().toISOString().replace(/[:.]/g, '-')}-`));
  const planPath = path.join(output, 'input.snapshot.json');
  await writeFile(planPath, JSON.stringify(plan, null, 2));
  console.log(`Run output: ${output}`);
  if (options.trace) console.warn('Tracing is enabled: traces can contain unmasked credentials and page data. Restrict access and retention.');
  const code = await new Promise<number>((resolve, reject) => {
    const child = spawn(process.execPath, [
      require.resolve('@playwright/test/cli'), 'test', '--config',
      path.join(__dirname, options.workspace ? 'playwright.service.config.js' : 'playwright.config.js'),
    ], {
      stdio: 'inherit',
      env: {
        ...process.env, RUNNER_PLAN: planPath, RUNNER_OUTPUT: output,
        RUNNER_HEADED: String(Boolean(options.headed)), RUNNER_TRACE: String(Boolean(options.trace)),
        PLAYWRIGHT_HTML_OPEN: 'never',
      },
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (signal) console.error(`Playwright was interrupted by ${signal}.`);
      resolve(code ?? 1);
    });
  });
  try {
    for (const filename of ['results.json', 'index.html', 'results.xlsx', 'junit.xml', path.join('playwright-report', 'index.html')]) {
      await access(path.join(output, filename));
    }
  }
  catch { throw new Error(`Playwright exited with code ${code} without completing reports. See terminal output. Run folder: ${output}`); }
  console.log(`Step report: ${path.join(output, 'index.html')}`);
  return { code, output };
}
