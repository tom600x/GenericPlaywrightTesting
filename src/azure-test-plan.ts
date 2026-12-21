import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

type Relation = { rel: string; url: string; attributes?: { name?: string } };
type Point = { id: number; testCase: { id: string } };
type Result = { id: number; testPoint: { id: string } };
type SuiteCase = { workItem: { id: number } };
type List<T> = { value: T[] };
type Attachment = { id: string; name: string };
type CaseOptions = {
  collection: string; project: string; token: string; environment: string; scenario?: string;
  output: string; workspace: boolean;
};
type Options = CaseOptions & {
  plan: number; suite: number; cases?: number[]; points: number[]; buildId: string;
};

function ids(value: string, label: string): number[] {
  const parts = value.split(',').map(part => part.trim());
  if (!parts.length || parts.some(part => !/^[1-9]\d*$/.test(part) || !Number.isSafeInteger(Number(part)))) {
    throw new Error(`${label} must contain positive integer IDs separated by commas.`);
  }
  const result = parts.map(Number);
  if (new Set(result).size !== result.length) throw new Error(`${label} contains duplicate IDs.`);
  return result;
}

export function selectAttachments(relations: Relation[]): Attachment[] {
  const groups = new Map<string, Map<string, Attachment>>();
  for (const relation of relations) {
    if (relation.rel !== 'AttachedFile') continue;
    const name = relation.attributes?.name ?? '';
    const match = /^(.*)\.(xlsx|json)$/i.exec(name);
    if (!match || !match[1]) continue;
    const id = /\/_apis\/wit\/attachments\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\?|$)/i.exec(relation.url)?.[1];
    if (!id) throw new Error(`Attachment "${name}" has an invalid Azure DevOps attachment ID.`);
    const key = match[1].toLowerCase();
    const ext = match[2]!.toLowerCase();
    const formats = groups.get(key) ?? new Map<string, Attachment>();
    if (formats.has(ext)) throw new Error(`Multiple ${ext} attachments share the name "${match[1]}".`);
    formats.set(ext, { id, name });
    groups.set(key, formats);
  }
  if (!groups.size) throw new Error('No .xlsx or .json attachments found on the test case.');
  return [...groups.values()].map(formats => formats.get('xlsx') ?? formats.get('json')!);
}

class DevOps {
  private readonly base: string;
  constructor(collection: string, project: string, private readonly token: string) {
    const url = new URL(collection);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
      throw new Error('SYSTEM_COLLECTIONURI must be an HTTPS Azure DevOps collection URL.');
    }
    this.base = `${url.toString().replace(/\/+$/, '')}/${encodeURIComponent(project)}/_apis/`;
  }

  private async response(resource: string, method = 'GET', body?: unknown): Promise<Response> {
    const url = new URL(resource, this.base);
    url.searchParams.set('api-version', '7.1');
    const response = await fetch(url, {
      method, redirect: 'error',
      headers: { Authorization: `Bearer ${this.token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`Azure DevOps ${method} ${url.pathname} returned HTTP ${response.status}.`);
    return response;
  }

  async request<T>(resource: string, method = 'GET', body?: unknown, binary = false): Promise<T> {
    const response = await this.response(resource, method, body);
    return (binary ? Buffer.from(await response.arrayBuffer()) : await response.json()) as T;
  }

  async suiteCases(plan: number, suite: number): Promise<number[]> {
    const resource = `testplan/Plans/${plan}/Suites/${suite}/TestCase?isRecursive=false`;
    const cases: number[] = [];
    const tokens = new Set<string>();
    let token: string | null = null;
    do {
      const suffix = token ? `&continuationToken=${encodeURIComponent(token)}` : '';
      const response = await this.response(resource + suffix);
      const page = await response.json() as List<SuiteCase>;
      if (!Array.isArray(page.value)) throw new Error('Azure DevOps returned an invalid suite test case list.');
      for (const item of page.value) {
        const id = item.workItem?.id;
        if (!Number.isSafeInteger(id) || id < 1 || cases.includes(id)) {
          throw new Error('Azure DevOps returned an invalid or duplicate suite test case ID.');
        }
        cases.push(id);
      }
      token = response.headers.get('x-ms-continuationtoken');
      if (token && tokens.has(token)) throw new Error('Azure DevOps repeated a suite test case continuation token.');
      if (token) tokens.add(token);
    } while (token);
    if (!cases.length) throw new Error('The selected suite has no direct test cases.');
    return cases;
  }

  async list<T>(resource: string): Promise<T[]> {
    const all: T[] = [];
    for (let skip = 0; ; skip += 100) {
      const separator = resource.includes('?') ? '&' : '?';
      const page = await this.request<List<T>>(`${resource}${separator}$top=100&$skip=${skip}`);
      if (!Array.isArray(page.value)) throw new Error('Azure DevOps returned an invalid list response.');
      all.push(...page.value);
      if (page.value.length < 100) return all;
    }
  }
}

async function executeWorkbook(filename: string, options: CaseOptions, caseOutput: string): Promise<number> {
  const args = [path.join(__dirname, 'cli.js'), 'run', filename, '--env', options.environment, '--output', caseOutput];
  if (options.scenario) args.push('--scenario', options.scenario);
  if (options.workspace) args.push('--workspace');
  const env = { ...process.env };
  delete env.SYSTEM_ACCESSTOKEN;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { stdio: 'inherit', env });
    child.once('error', reject);
    child.once('exit', (code, signal) => signal ? reject(new Error(`Runner interrupted by ${signal}.`)) : resolve(code ?? 1));
  });
}

async function executeCase(api: DevOps, caseId: number, options: CaseOptions, execute = executeWorkbook, requireType = false): Promise<boolean> {
  const item = await api.request<{ fields?: { 'System.WorkItemType'?: string }; relations?: Relation[] }>(
    `wit/workitems/${caseId}?$expand=relations`);
  if ((requireType || item.fields) && item.fields?.['System.WorkItemType'] !== 'Test Case') {
    throw new Error(`Work item ${caseId} is not a Test Case.`);
  }
  const attachments = selectAttachments(item.relations ?? []);
  const dir = path.join(options.output, `case-${caseId}`);
  const input = await mkdtemp(path.join(os.tmpdir(), 'playwright-workbook-'));
  let passed = true;
  try {
    for (const [index, attachment] of attachments.entries()) {
      const ext = path.extname(attachment.name).toLowerCase();
      const file = path.join(input, `workbook-${index + 1}${ext}`);
      const content = await api.request<Buffer>(`wit/attachments/${attachment.id}`, 'GET', undefined, true);
      await writeFile(file, content, { flag: 'wx' });
      console.log(`Running test case ${caseId}, workbook ${index + 1} of ${attachments.length}: ${JSON.stringify(attachment.name)}.`);
      if (await execute(file, options, path.join(dir, 'reports')) !== 0) passed = false;
    }
  } finally {
    await rm(input, { recursive: true });
  }
  return passed;
}

export async function runTestCase(options: CaseOptions & { caseId: number }, execute = executeWorkbook): Promise<boolean> {
  if (!Number.isSafeInteger(options.caseId) || options.caseId < 1) throw new Error('TEST_CASE_ID must be a positive integer.');
  return executeCase(new DevOps(options.collection, options.project, options.token), options.caseId, options, execute, true);
}

export async function runTestPlan(options: Options, execute = executeWorkbook): Promise<boolean> {
  const api = new DevOps(options.collection, options.project, options.token);
  const cases = options.cases ?? await api.suiteCases(options.plan, options.suite);
  const points = await api.list<Point>(`test/Plans/${options.plan}/Suites/${options.suite}/points?testPointIds=${options.points.join(',')}`);
  const selected = points.filter(point => options.points.includes(point.id));
  if (selected.length !== options.points.length || selected.length !== cases.length ||
      new Set(selected.map(point => point.id)).size !== options.points.length ||
      new Set(selected.map(point => Number(point.testCase?.id))).size !== cases.length ||
      selected.some(point => !cases.includes(Number(point.testCase?.id)))) {
    throw new Error('Each selected test case must have exactly one selected test point in the specified plan and suite.');
  }
  const run = await api.request<{ id: number }>('test/runs', 'POST', {
    name: `Playwright workbook - pipeline ${options.buildId}`, automated: false,
    plan: { id: String(options.plan) }, pointIds: options.points,
  });
  if (!Number.isSafeInteger(run.id) || run.id < 1) throw new Error('Azure DevOps did not return a valid test run ID.');
  console.log(`Azure DevOps test run: ${run.id}`);
  let completed = false;
  try {
    const results = await api.list<Result>(`test/Runs/${run.id}/results`);
    const byPoint = new Map<number, Result[]>();
    for (const result of results) {
      const id = Number(result.testPoint?.id);
      byPoint.set(id, [...(byPoint.get(id) ?? []), result]);
    }
    if (options.points.some(id => byPoint.get(id)?.length !== 1) || results.length !== options.points.length) {
      throw new Error(`Test run ${run.id} did not return exactly one result per selected test point.`);
    }
    let failed = false;
    for (const point of selected) {
      const caseId = Number(point.testCase.id);
      let outcome: 'Passed' | 'Failed' | 'Blocked' = 'Passed';
      let comment = `Playwright pipeline ${options.buildId}. See pipeline artifacts for the full report.`;
      try {
        if (!await executeCase(api, caseId, options, execute)) outcome = 'Failed';
      } catch (error) {
        outcome = 'Blocked';
        const message = error instanceof Error ? error.message : String(error);
        console.error(`Test case ${caseId} could not complete: ${message}`);
        comment = `Playwright pipeline ${options.buildId} could not complete. See pipeline log.`;
      }
      if (outcome !== 'Passed') failed = true;
      await api.request(`test/Runs/${run.id}/results`, 'PATCH', [{
        id: byPoint.get(point.id)![0]!.id, state: 'Completed', outcome, comment,
      }]);
      console.log(`Test case ${caseId}, point ${point.id}: ${outcome}`);
    }
    await api.request(`test/runs/${run.id}`, 'PATCH', { state: 'Completed' });
    completed = true;
    return !failed;
  } finally {
    if (!completed) {
      try { await api.request(`test/runs/${run.id}`, 'PATCH', { state: 'Aborted' }); }
      catch (error) { console.error(`Could not abort test run ${run.id}: ${error instanceof Error ? error.message : String(error)}`); }
    }
  }
}

function required(name: string): string {
  const value = process.env[name];
  if (!value || value.startsWith('$(')) throw new Error(`Set ${name}.`);
  return value;
}

async function main(): Promise<void> {
  const plan = ids(required('TEST_PLAN_ID'), 'TEST_PLAN_ID');
  const suite = ids(required('TEST_SUITE_ID'), 'TEST_SUITE_ID');
  if (plan.length !== 1 || suite.length !== 1) throw new Error('Select exactly one plan and suite.');
  const scenario = process.env.TEST_SCENARIO;
  const caseIds = process.env.TEST_CASE_IDS?.trim();
  const passed = await runTestPlan({
    collection: required('SYSTEM_COLLECTIONURI'), token: required('SYSTEM_ACCESSTOKEN'),
    project: required('SOURCE_PROJECT'), plan: plan[0]!, suite: suite[0]!,
    cases: !caseIds || caseIds === 'ALL' ? undefined : ids(caseIds, 'TEST_CASE_IDS'),
    points: ids(required('TEST_POINT_IDS'), 'TEST_POINT_IDS'),
    environment: required('TEST_ENVIRONMENT'), scenario: scenario && scenario !== 'ALL' ? scenario : undefined,
    output: required('RESULTS_DIR'), workspace: process.env.USE_WORKSPACE === 'true',
    buildId: required('BUILD_BUILDID'),
  });
  if (!passed) process.exitCode = 1;
}

if (require.main === module) {
  void main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
