import ExcelJS from 'exceljs';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { downloadTypes } from './download';
import { actions, columns, emptyDocument, locatorTypes } from './model';
import type { Action, ElementDefinition, ExecutionPlan, LocatorType, Row, SheetName, StepDefinition, WorkbookDocument } from './model';

const sheets = Object.keys(columns) as SheetName[];
const roles = new Set([
  'alert', 'alertdialog', 'application', 'article', 'banner', 'blockquote', 'button',
  'caption', 'cell', 'checkbox', 'code', 'columnheader', 'combobox', 'complementary',
  'contentinfo', 'definition', 'deletion', 'dialog', 'directory', 'document', 'emphasis',
  'feed', 'figure', 'form', 'generic', 'grid', 'gridcell', 'group', 'heading', 'img',
  'insertion', 'link', 'list', 'listbox', 'listitem', 'log', 'main', 'marquee', 'math',
  'menu', 'menubar', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'meter', 'navigation',
  'none', 'note', 'option', 'paragraph', 'presentation', 'progressbar', 'radio',
  'radiogroup', 'region', 'row', 'rowgroup', 'rowheader', 'scrollbar', 'search',
  'searchbox', 'separator', 'slider', 'spinbutton', 'status', 'strong', 'subscript',
  'superscript', 'switch', 'tab', 'table', 'tablist', 'tabpanel', 'term', 'textbox',
  'time', 'timer', 'toolbar', 'tooltip', 'tree', 'treegrid', 'treeitem',
]);

export function parseDocument(input: unknown): WorkbookDocument {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Workbook JSON must be an object.');
  const document = emptyDocument();
  for (const key of Object.keys(input)) {
    if (!sheets.includes(key as SheetName)) throw new Error(`Unknown worksheet "${key}".`);
  }
  for (const sheet of sheets) {
    const rows: unknown = Reflect.get(input, sheet);
    if (!Array.isArray(rows)) throw new Error(`Missing worksheet array "${sheet}".`);
    document[sheet] = rows.map((row: unknown, index: number) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error(`${sheet} row ${index + 2}: expected an object.`);
      const result: Row = Object.create(null) as Row;
      for (const key of Object.keys(row)) {
        if (!(columns[sheet] as readonly string[]).includes(key)) throw new Error(`${sheet} row ${index + 2}: unknown column "${key}".`);
        const value: unknown = Reflect.get(row, key);
        if (typeof value !== 'string') throw new Error(`${sheet} row ${index + 2}, ${key}: use a string (including numbers and dates).`);
        result[key] = value;
      }
      return result;
    });
  }
  return document;
}

export async function readDocument(filename: string): Promise<WorkbookDocument> {
  if (path.extname(filename).toLowerCase() === '.json') {
    return parseDocument(JSON.parse(await readFile(filename, 'utf8')) as unknown);
  }
  if (path.extname(filename).toLowerCase() !== '.xlsx') throw new Error('Input must be .xlsx or .json.');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filename);
  const document = emptyDocument();
  for (const sheet of sheets) {
    const worksheet = workbook.getWorksheet(sheet);
    if (!worksheet) throw new Error(`Missing worksheet "${sheet}".`);
    const headers: string[] = [];
    worksheet.getRow(1).eachCell((cell, index) => {
      if (typeof cell.value !== 'string') throw new Error(`${sheet}: headers must be text.`);
      const header = cell.value.trim();
      if (!(columns[sheet] as readonly string[]).includes(header)) throw new Error(`${sheet}: unknown column "${header}".`);
      if (headers.includes(header)) throw new Error(`${sheet}: duplicate column "${header}".`);
      headers[index - 1] = header;
    });
    for (const header of columns[sheet]) {
      if (sheet === 'Elements' && header === 'Frame') continue;
      if (!headers.includes(header)) throw new Error(`${sheet}: missing column "${header}".`);
    }
    for (let index = 2; index <= worksheet.rowCount; index++) {
      const row: Row = Object.create(null) as Row;
      for (const header of headers) row[header] = '';
      worksheet.getRow(index).eachCell((cell, column) => {
        const header = headers[column - 1];
        if (!header) throw new Error(`${sheet} row ${index}: cell has no column header.`);
        if (cell.value instanceof Date) throw new Error(`${sheet} row ${index}, ${header}: store dates as Text, not Excel dates.`);
        if (cell.type === ExcelJS.ValueType.Hyperlink) {
          throw new Error(`${sheet} row ${index}, ${header}: hyperlinks are unsupported; remove the hyperlink and keep the URL as plain text.`);
        }
        if (typeof cell.value === 'object' && cell.value !== null) {
          throw new Error(`${sheet} row ${index}, ${header}: formulas, hyperlinks and rich text are unsupported; use plain text.`);
        }
        row[header] = cell.value === null ? '' : String(cell.value);
      });
      // Preserve physical Excel row numbers, including blank rows.
      document[sheet].push(row);
    }
    // Dropdown formatting extends beyond data; do not export those empty tail rows.
    while (document[sheet].length && Object.values(document[sheet].at(-1)!).every(value => !value.trim())) {
      document[sheet].pop();
    }
  }
  return document;
}

export async function writeDocument(document: WorkbookDocument, filename: string): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Excel Playwright Runner';
  for (const sheet of sheets) {
    const worksheet = workbook.addWorksheet(sheet, { views: [{ state: 'frozen', ySplit: 1 }] });
    worksheet.columns = columns[sheet].map(header => ({
      header, key: header, width: ['Description', 'Locator', 'Value', 'Expected'].includes(header) ? 42 : 22,
      style: { numFmt: '@' },
    }));
    for (const row of document[sheet]) worksheet.addRow(row);
    worksheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(worksheet.rowCount, 1), column: columns[sheet].length } };
    worksheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    worksheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF126782' } };
    const choices: Record<string, readonly string[]> = {
      Action: actions, Screenshot: ['After', 'Failure', 'None'], Enabled: ['true', 'false'],
      LocatorType: locatorTypes, Mask: ['true', 'false'],
    };
    for (const [header, values] of Object.entries(choices)) {
      const index = (columns[sheet] as readonly string[]).indexOf(header) + 1;
      if (!index) continue;
      for (let row = 2; row <= Math.max(document[sheet].length + 1, 200); row++) {
        worksheet.getCell(row, index).dataValidation = {
          type: 'list', allowBlank: true, formulae: [`"${values.join(',')}"`],
          showErrorMessage: true, errorTitle: 'Unsupported value', error: 'Select a value from the list.',
        };
      }
    }
  }
  await mkdir(path.dirname(path.resolve(filename)), { recursive: true });
  await workbook.xlsx.writeFile(filename);
}

function activeRows(document: WorkbookDocument, sheet: SheetName): { row: Row; at: string; index: number }[] {
  return document[sheet].flatMap((row, index) =>
    Object.values(row).some(value => value.trim() !== '') ? [{ row, at: `${sheet} row ${index + 2}`, index: index + 2 }] : []);
}
function required(row: Row, key: string, at: string): string {
  const value = row[key]?.trim();
  if (!value) throw new Error(`${at}: ${key} is required.`);
  return value;
}
function flag(value: string | undefined, fallback: boolean, at: string): boolean {
  if (!value?.trim()) return fallback;
  if (!['true', 'false'].includes(value.trim().toLowerCase())) throw new Error(`${at}: expected true or false.`);
  return value.trim().toLowerCase() === 'true';
}
function positive(value: string, at: string): number {
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error(`${at}: expected a positive integer.`);
  return Number(value);
}
function addUnique<T>(map: Record<string, T>, key: string, value: T, at: string): void {
  if (Object.hasOwn(map, key)) throw new Error(`${at}: duplicate key "${key}".`);
  map[key] = value;
}
function dictionary<T>(): Record<string, T> { return Object.create(null) as Record<string, T>; }

export function buildPlan(document: WorkbookDocument, source: string, environment: string, filter?: string): ExecutionPlan {
  const settings = dictionary<string>();
  for (const { row, at } of activeRows(document, 'Settings')) {
    const key = required(row, 'Key', at);
    if (!['SchemaVersion', 'DefaultTimeoutMs'].includes(key)) throw new Error(`${at}: unknown setting "${key}".`);
    addUnique(settings, key, required(row, 'Value', at), at);
  }
  if (settings.SchemaVersion !== '1') throw new Error('Settings: SchemaVersion must be 1.');
  const defaultTimeout = positive(settings.DefaultTimeoutMs ?? '10000', 'Settings DefaultTimeoutMs');
  const environments = dictionary<Record<string, string>>();
  for (const { row, at } of activeRows(document, 'Environments')) {
    const name = required(row, 'Environment', at);
    const values = environments[name] ??= dictionary<string>();
    addUnique(values, required(row, 'Key', at), row.Value ?? '', at);
  }
  const variables = environments[environment];
  if (!variables) throw new Error(`Environments: unknown environment "${environment}".`);
  const datasets = dictionary<Record<string, string>>();
  for (const { row, at } of activeRows(document, 'Data')) {
    const name = required(row, 'Dataset', at);
    const values = datasets[name] ??= dictionary<string>();
    addUnique(values, required(row, 'Key', at), row.Value ?? '', at);
  }
  const elements = dictionary<ElementDefinition>();
  for (const { row, at } of activeRows(document, 'Elements')) {
    const name = required(row, 'Name', at);
    const type = required(row, 'LocatorType', at);
    if (!(locatorTypes as readonly string[]).includes(type)) throw new Error(`${at}: unknown LocatorType "${type}".`);
    if (type === 'Role' && !roles.has(row.Role ?? '')) throw new Error(`${at}: Role must be a supported ARIA role.`);
    addUnique(elements, name, {
      name, type: type as LocatorType, locator: required(row, 'Locator', at),
      role: row.Role ?? '', mask: flag(row.Mask, false, `${at} Mask`), frame: row.Frame?.trim() ?? '',
    }, at);
  }
  const definitions = dictionary<{ row: Row; at: string }>();
  for (const { row, at } of activeRows(document, 'Scenarios')) {
    addUnique(definitions, required(row, 'Scenario', at), { row, at }, at);
  }
  const steps = dictionary<StepDefinition[]>();
  for (const { row, at, index } of activeRows(document, 'Steps')) {
    const name = required(row, 'Scenario', at);
    if (!Object.hasOwn(definitions, name)) throw new Error(`${at}: unknown Scenario "${name}".`);
    const number = positive(required(row, 'Step', at), `${at} Step`);
    const action = required(row, 'Action', at);
    if (!(actions as readonly string[]).includes(action)) throw new Error(`${at}: unknown Action "${action}".`);
    const target = row.Target?.trim() ?? '';
    if (action === 'Navigate') {
      if (!Object.hasOwn(variables, target)) throw new Error(`${at}: Navigate Target must name an Environments key.`);
    } else if (!['AssertUrl', 'Screenshot'].includes(action) && !Object.hasOwn(elements, target)) {
      throw new Error(`${at}: unknown element Target "${target}".`);
    }
    if (['Fill', 'SelectOption', 'PressKey'].includes(action) && row.Value === undefined) throw new Error(`${at}: Value is required (Fill may be empty).`);
    if (['SelectOption', 'PressKey'].includes(action) && !row.Value?.trim()) throw new Error(`${at}: Value cannot be empty.`);
    if (['AssertText', 'AssertValue', 'AssertUrl'].includes(action) && row.Expected === undefined) throw new Error(`${at}: Expected is required (may be empty for text/value).`);
    if (action === 'AssertUrl' && !row.Expected?.trim()) throw new Error(`${at}: Expected URL is required.`);
    if (action === 'ClickAndAcceptConfirm' && !row.Expected?.trim()) throw new Error(`${at}: expected confirmation message is required.`);
    if (action === 'AssertTextMatches' && !row.Expected?.trim()) throw new Error(`${at}: Expected regular expression is required.`);
    if (action === 'CaptureText') {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(row.Value ?? '')) throw new Error(`${at}: CaptureText Value must be a variable name.`);
      if (!row.Expected?.trim()) throw new Error(`${at}: CaptureText Expected regular expression is required.`);
    }
    const screenshot = row.Screenshot?.trim() || 'After';
    if (!['After', 'Failure', 'None'].includes(screenshot)) throw new Error(`${at}: unknown Screenshot policy "${screenshot}".`);
    const scenarioSteps = steps[name] ??= [];
    if (scenarioSteps.some(step => step.number === number)) throw new Error(`${at}: duplicate Step ${number} in "${name}".`);
    scenarioSteps.push({
      row: index, number, description: required(row, 'Description', at), action: action as Action,
      target, value: row.Value ?? '', expected: row.Expected ?? '',
      screenshot: screenshot as StepDefinition['screenshot'],
      enabled: flag(row.Enabled, true, `${at} Enabled`),
      timeoutMs: positive(row.TimeoutMs?.trim() || String(defaultTimeout), `${at} TimeoutMs`),
    });
  }
  const scenarios: ExecutionPlan['scenarios'] = [];
  for (const [name, { row, at }] of Object.entries(definitions)) {
    const scenarioSteps = steps[name]?.sort((a, b) => a.number - b.number);
    if (!scenarioSteps?.length) throw new Error(`${at}: scenario "${name}" has no steps.`);
    const names = row.Datasets?.trim() ? row.Datasets.split(',').map(value => value.trim()) : [''];
    if (new Set(names).size !== names.length || names.some(name => name === '') && names.length > 1) throw new Error(`${at}: invalid or duplicate Datasets.`);
    for (const dataset of names) {
      if (dataset && !Object.hasOwn(datasets, dataset)) throw new Error(`${at}: unknown Dataset "${dataset}".`);
      scenarios.push({
        id: `scenario-${scenarios.length + 1}`, name, description: row.Description ?? '',
        enabled: flag(row.Enabled, true, `${at} Enabled`), tags: row.Tags?.split(',').map(tag => tag.trim()).filter(Boolean) ?? [],
        dataset, data: dataset ? datasets[dataset]! : dictionary<string>(), steps: scenarioSteps,
      });
    }
  }
  if (!scenarios.length) throw new Error('Scenarios: at least one scenario is required.');
  const plan: ExecutionPlan = { schemaVersion: '1', source: path.resolve(source), environment, variables, elements, scenarios };
  // Validate references before browser launch; retain symbolic secret references in the plan.
  for (const scenario of scenarios) {
    const captures = dictionary<string>();
    for (const step of scenario.steps) {
      const context = { data: scenario.data, variables, captures, secrets: false };
      interpolate(step.value, context);
      const expected = interpolate(step.expected, context);
      if ((['AssertTextMatches', 'CaptureText'].includes(step.action) || step.action === 'Download' && expected.trim())
        && !expected.includes('${env:')) {
        textPattern(expected, `Steps row ${step.row}`);
      }
      if (step.action === 'Download') {
        const type = interpolate(step.value, context);
        if (!(downloadTypes as readonly string[]).includes(type)) {
          throw new Error(`Steps row ${step.row}: Download Value must be ${downloadTypes.join(' or ')}.`);
        }
      }
      if (step.action === 'Navigate') {
        const url = interpolate(variables[step.target]!, context);
        if (!url.includes('${env:')) assertHttpUrl(url, `Steps row ${step.row} Navigate`);
      }
      if (step.enabled && step.action === 'CaptureText') {
        addUnique(captures, step.value, 'capture-placeholder', `Steps row ${step.row}`);
      }
    }
  }
  if (filter) {
    plan.scenarios = scenarios.filter(scenario => scenario.name === filter);
    if (!plan.scenarios.length) throw new Error(`No scenario named "${filter}".`);
  }
  return plan;
}

export function textPattern(value: string, at: string): RegExp {
  if (!value.trim()) throw new Error(`${at}: Expected regular expression is required.`);
  try { return new RegExp(value); }
  catch { throw new Error(`${at}: Expected is not a valid regular expression.`); }
}

export function assertHttpUrl(value: string, at: string): void {
  let url: URL;
  try { url = new URL(value); } catch { throw new Error(`${at}: expected an absolute http(s) URL.`); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error(`${at}: expected http(s) URL without embedded credentials.`);
}

export function interpolate(value: string, context: {
  data: Record<string, string>; variables: Record<string, string>; captures?: Record<string, string>; secrets: boolean;
}, depth = 0): string {
  if (depth > 10) throw new Error('Variable references are cyclic or nested more than 10 levels.');
  return value.replace(/\$\{([^}]+)\}/g, (_match: string, token: string) => {
    const separator = token.indexOf(':');
    const kind = token.slice(0, separator);
    const key = token.slice(separator + 1);
    if (separator < 1 || !key || !['data', 'var', 'env', 'capture'].includes(kind)) throw new Error(`Unsupported reference "\${${token}}".`);
    if (kind === 'env') {
      if (process.env[key] === undefined) throw new Error(`Missing environment variable "${key}".`);
      return context.secrets ? process.env[key]! : `\${env:${key}}`;
    }
    if (kind === 'capture') {
      if (!context.captures || !Object.hasOwn(context.captures, key)) throw new Error(`Unknown capture reference "${key}".`);
      return context.captures[key]!;
    }
    const map = kind === 'data' ? context.data : context.variables;
    if (!Object.hasOwn(map, key)) throw new Error(`Unknown ${kind} reference "${key}".`);
    return interpolate(map[key]!, context, depth + 1);
  });
}
