import { runTestCase } from './azure-test-plan';

function required(name: string): string {
  const value = process.env[name];
  if (!value || value.startsWith('$(')) throw new Error(`Set ${name}.`);
  return value;
}

async function main(): Promise<void> {
  const value = required('TEST_CASE_ID');
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new Error('TEST_CASE_ID must be a positive integer.');
  }
  const scenario = process.env.TEST_SCENARIO;
  const passed = await runTestCase({
    collection: required('SYSTEM_COLLECTIONURI'),
    project: required('SOURCE_PROJECT'),
    token: required('SYSTEM_ACCESSTOKEN'),
    caseId: Number(value),
    environment: required('TEST_ENVIRONMENT'),
    scenario: scenario && scenario !== 'ALL' ? scenario : undefined,
    output: required('RESULTS_DIR'),
    workspace: process.env.USE_WORKSPACE === 'true',
  });
  if (!passed) process.exitCode = 1;
}

if (require.main === module) {
  void main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
