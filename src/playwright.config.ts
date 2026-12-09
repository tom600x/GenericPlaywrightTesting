import { defineConfig } from '@playwright/test';
import path from 'node:path';

const output = process.env.RUNNER_OUTPUT;
if (!output || !process.env.RUNNER_PLAN) throw new Error('Use the runner CLI to start workbook tests.');
export default defineConfig({
  testDir: __dirname,
  testMatch: 'generic.spec.js',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 0,
  outputDir: path.join(output, 'evidence'),
  preserveOutput: 'always',
  reporter: [
    ['list', { printSteps: true }],
    ['html', { outputFolder: path.join(output, 'playwright-report'), open: 'never' }],
    ['junit', { outputFile: path.join(output, 'junit.xml') }],
    [path.join(__dirname, 'reporter.js')],
  ],
  use: {
    browserName: 'chromium',
    headless: process.env.RUNNER_HEADED !== 'true',
    screenshot: 'off',
    video: 'off',
    trace: process.env.RUNNER_TRACE === 'true' ? 'retain-on-failure' : 'off',
    viewport: { width: 1440, height: 900 },
    actionTimeout: 10000,
  },
});
