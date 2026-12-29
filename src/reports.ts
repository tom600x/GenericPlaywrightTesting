import ExcelJS from 'exceljs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ExecutionPlan, ScenarioResult, Status } from './model';

function html(value: string | number): string {
  return String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
}
export async function writeReports(
  output: string, plan: ExecutionPlan, scenarios: ScenarioResult[], outcome: string, errors: string[],
): Promise<void> {
  const totals: Record<Status, number> = { Passed: 0, Failed: 0, Blocked: 0, Skipped: 0 };
  for (const scenario of scenarios) for (const step of scenario.steps) totals[step.status]++;
  const report = { outcome, createdAt: new Date().toISOString(), source: plan.source, environment: plan.environment, totals, errors, scenarios };
  const sections = scenarios.map(scenario => `
    <section><h2>${html(scenario.name)}${scenario.dataset ? ` [${html(scenario.dataset)}]` : ''} - ${html(scenario.status)}</h2>
    ${scenario.error ? `<pre>${html(scenario.error)}</pre>` : ''}
    <table><thead><tr><th>Step / Excel row</th><th>Description</th><th>Action / Target</th><th>Status</th><th>Duration</th><th>Evidence / Error</th></tr></thead>
    <tbody>${scenario.steps.map(step => `<tr><td>${step.number} / ${step.row}</td><td>${html(step.description)}</td>
    <td>${html(step.action)}<br>${html(step.target)}</td><td class="${step.status}">${step.status}</td><td>${step.durationMs} ms</td>
    <td>${step.screenshot ? `<a href="${html(step.screenshot)}"><img loading="lazy" src="${html(step.screenshot)}" alt="Step ${step.number} screenshot"></a>` : ''}
    ${step.download ? `<p>Downloaded ${html(step.download)}</p>` : ''}
    ${step.error ? `<pre>${html(step.error)}</pre>` : ''}</td></tr>`).join('')}</tbody></table></section>`).join('');
  await writeFile(path.join(output, 'index.html'), `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Workbook test results</title><style>
body{font:15px system-ui;margin:2rem;color:#17212b}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccd3da;padding:.6rem;text-align:left;vertical-align:top}
th{background:#eef4f7}img{max-width:320px;max-height:200px}pre{white-space:pre-wrap;overflow-wrap:anywhere;max-width:75rem}
.Passed{color:#176132}.Failed{color:#ad1f1f}.Blocked{color:#865400}.Skipped{color:#5d6570}section{margin-top:2rem}
</style></head><body><h1>Workbook test results: ${html(outcome)}</h1>
<p>${html(plan.source)} | Environment: ${html(plan.environment)}</p>
<p>${Object.entries(totals).map(([key, count]) => `${key}: ${count}`).join(' | ')}</p>
<p><a href="playwright-report/index.html">Detailed Playwright report</a> | <a href="results.xlsx">Excel results</a> | <a href="results.json">JSON results</a></p>
${errors.map(error => `<pre>${html(error)}</pre>`).join('')}${sections}</body></html>`);

  const workbook = new ExcelJS.Workbook();
  const summary = workbook.addWorksheet('Summary');
  summary.addRows([
    ['Source', plan.source], ['Environment', plan.environment], ['Outcome', outcome],
    ...Object.entries(totals), ...errors.map(error => ['Run error', error]),
  ]);
  summary.getColumn(1).width = 22;
  summary.getColumn(2).width = 100;
  const scenarioSheet = workbook.addWorksheet('Scenarios');
  scenarioSheet.addRow(['Scenario', 'Dataset', 'Status', 'Error']);
  for (const scenario of scenarios) scenarioSheet.addRow([scenario.name, scenario.dataset, scenario.status, scenario.error ?? '']);
  const sheet = workbook.addWorksheet('Steps', { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.addRow(['Scenario', 'Dataset', 'Step', 'Excel row', 'Description', 'Action', 'Target', 'Status', 'DurationMs', 'Screenshot', 'Error', 'Download']);
  for (const scenario of scenarios) {
    for (const step of scenario.steps) {
      sheet.addRow([scenario.name, scenario.dataset, step.number, step.row, step.description, step.action,
        step.target, step.status, step.durationMs,
        step.screenshot ? { text: 'Open screenshot', hyperlink: step.screenshot } : '', step.error ?? '', step.download ?? '']);
    }
  }
  for (const worksheet of [scenarioSheet, sheet]) {
    worksheet.getRow(1).font = { bold: true };
    worksheet.columns.forEach(column => { column.width = 24; });
  }
  await workbook.xlsx.writeFile(path.join(output, 'results.xlsx'));
  // Written last so consumers never mistake a partial custom report for completion.
  await writeFile(path.join(output, 'results.json'), JSON.stringify(report, null, 2));
}
