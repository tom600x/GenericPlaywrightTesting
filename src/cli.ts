import { parseArgs } from 'node:util';
import { access, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildPlan, readDocument, writeDocument } from './workbook';
import { emptyDocument } from './model';
import { runPlan } from './run';

const help = `Excel Playwright Runner

  npm start -- template <output.xlsx>
  npm start -- validate <input.xlsx|input.json> [--env local] [--scenario Name]
  npm start -- run <input.xlsx|input.json> [--env local] [--scenario Name]
                   [--output results] [--headed] [--trace] [--workspace]
  npm start -- from-json <input.json> <output.xlsx>
  npm start -- to-json <input.xlsx> <output.json>
Build first: npm run build
Install Chromium once: npx playwright install chromium
Existing authoring files are never overwritten.
`;

async function ensureNew(filename: string): Promise<void> {
  try { await access(filename); }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return;
    throw error;
  }
  throw new Error(`Refusing to overwrite "${filename}". Choose a new output filename.`);
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true, strict: true,
    options: {
      env: { type: 'string', default: 'local' }, scenario: { type: 'string' },
      output: { type: 'string', default: 'results' }, headed: { type: 'boolean', default: false },
      trace: { type: 'boolean', default: false }, workspace: { type: 'boolean', default: false }, help: { type: 'boolean', short: 'h' },
    },
  });
  const [command, input, destination] = positionals;
  if (values.help || !command) { console.log(help); return; }
  if (!['template', 'validate', 'run', 'from-json', 'to-json'].includes(command)) throw new Error(`Unknown command "${command}".\n${help}`);
  const expected = ['from-json', 'to-json'].includes(command) ? 3 : 2;
  if (positionals.length !== expected) throw new Error(`Wrong arguments for "${command}".\n${help}`);
  if (command === 'template') {
    if (path.extname(input!).toLowerCase() !== '.xlsx') throw new Error('Template output must have an .xlsx extension.');
    await ensureNew(input!);
    const document = emptyDocument();
    document.Settings = [{ Key: 'SchemaVersion', Value: '1' }, { Key: 'DefaultTimeoutMs', Value: '10000' }];
    await writeDocument(document, input!);
    console.log(`Created ${path.resolve(input!)}`);
    return;
  }
  const document = await readDocument(input!);
  if (command === 'to-json') {
    if (path.extname(destination!).toLowerCase() !== '.json') throw new Error('JSON output must have a .json extension.');
    await ensureNew(destination!);
    await mkdir(path.dirname(path.resolve(destination!)), { recursive: true });
    await writeFile(destination!, JSON.stringify(document, null, 2), { flag: 'wx' });
    console.log(`Exported ${path.resolve(destination!)}`);
    return;
  }
  const plan = buildPlan(document, input!, values.env, values.scenario);
  if (command === 'from-json') {
    if (path.extname(input!).toLowerCase() !== '.json' || path.extname(destination!).toLowerCase() !== '.xlsx') throw new Error('Use from-json <input.json> <output.xlsx>.');
    await ensureNew(destination!);
    await writeDocument(document, destination!);
    console.log(`Created ${path.resolve(destination!)}`);
  } else if (command === 'validate') {
    console.log(`Valid: ${plan.scenarios.length} scenario/dataset run(s), ${plan.scenarios.reduce((sum, scenario) => sum + scenario.steps.length, 0)} step(s).`);
  } else {
    process.exitCode = (await runPlan(plan, values)).code;
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
