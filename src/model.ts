export const actions = [
  'Navigate', 'Click', 'ClickAndAcceptConfirm', 'Fill', 'SelectOption', 'Check', 'Uncheck', 'PressKey',
  'Hover', 'Focus', 'ScrollIntoView', 'AssertVisible', 'AssertText', 'AssertTextMatches',
  'AssertValue', 'AssertUrl', 'CaptureText', 'Screenshot', 'Download',
] as const;
export type Action = typeof actions[number];
export const locatorTypes = ['Role', 'Label', 'TestId', 'Placeholder', 'Text', 'Id', 'Css'] as const;
export type LocatorType = typeof locatorTypes[number];
export const columns = {
  Steps: ['Scenario', 'Step', 'Description', 'Action', 'Target', 'Value', 'Expected', 'Screenshot', 'Enabled', 'TimeoutMs'],
  Scenarios: ['Scenario', 'Description', 'Enabled', 'Tags', 'Datasets'],
  Elements: ['Name', 'LocatorType', 'Locator', 'Role', 'Mask', 'Frame'],
  Data: ['Dataset', 'Key', 'Value'],
  Environments: ['Environment', 'Key', 'Value'],
  Settings: ['Key', 'Value'],
} as const;
export type SheetName = keyof typeof columns;
export type Row = Record<string, string>;
export type WorkbookDocument = Record<SheetName, Row[]>;
export interface ElementDefinition {
  name: string;
  type: LocatorType;
  locator: string;
  role: string;
  mask: boolean;
  frame: string;
}
export interface StepDefinition {
  row: number;
  number: number;
  description: string;
  action: Action;
  target: string;
  value: string;
  expected: string;
  screenshot: 'After' | 'Failure' | 'None';
  enabled: boolean;
  timeoutMs: number;
}
export interface ScenarioDefinition {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  tags: string[];
  dataset: string;
  data: Record<string, string>;
  steps: StepDefinition[];
}
export interface ExecutionPlan {
  schemaVersion: '1';
  source: string;
  environment: string;
  variables: Record<string, string>;
  elements: Record<string, ElementDefinition>;
  scenarios: ScenarioDefinition[];
}
export type Status = 'Passed' | 'Failed' | 'Blocked' | 'Skipped';
export interface StepResult {
  row: number;
  number: number;
  description: string;
  action: Action;
  target: string;
  status: Status;
  durationMs: number;
  screenshot?: string;
  download?: string;
  error?: string;
}
export interface ScenarioResult {
  id: string;
  name: string;
  dataset: string;
  status: Status;
  steps: StepResult[];
  error?: string;
}
export function emptyDocument(): WorkbookDocument {
  return { Steps: [], Scenarios: [], Elements: [], Data: [], Environments: [], Settings: [] };
}
