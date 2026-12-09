import { emptyDocument } from '../src/model';
import type { Row, WorkbookDocument } from '../src/model';

export function sampleDocument(url = 'http://127.0.0.1:3000'): WorkbookDocument {
  const document = emptyDocument();
  document.Settings = [{ Key: 'SchemaVersion', Value: '1' }, { Key: 'DefaultTimeoutMs', Value: '10000' }];
  document.Environments = [{ Environment: 'local', Key: 'PolicyFormUrl', Value: url }];
  document.Scenarios = [{
    Scenario: 'PolicyClarification', Description: 'Complete and submit the demonstration policy form',
    Enabled: 'true', Tags: 'smoke,forms', Datasets: 'standard',
  }];
  document.Data = [
    { Dataset: 'standard', Key: 'Date', Value: '1/1/2026' },
    { Dataset: 'standard', Key: 'County', Value: 'Dauphin' },
    { Dataset: 'standard', Key: 'Name', Value: 'Test Team' },
    { Dataset: 'standard', Key: 'Telephone', Value: '555-555-5555' },
    { Dataset: 'standard', Key: 'Question', Value: 'Test 123' },
  ];
  document.Elements = [
    { Name: 'DateField', LocatorType: 'Label', Locator: 'Date' },
    { Name: 'CountyField', LocatorType: 'Label', Locator: 'County' },
    { Name: 'NameField', LocatorType: 'Label', Locator: 'Submitted by', Mask: 'true' },
    { Name: 'TelephoneField', LocatorType: 'Label', Locator: 'Telephone', Mask: 'true' },
    { Name: 'QuestionField', LocatorType: 'Label', Locator: 'Question' },
    { Name: 'SubmitButton', LocatorType: 'Role', Locator: 'Submit', Role: 'button' },
    { Name: 'Confirmation', LocatorType: 'TestId', Locator: 'confirmation' },
  ];
  const steps: Row[] = [
    { Description: 'Open policy form', Action: 'Navigate', Target: 'PolicyFormUrl' },
    { Description: 'Confirm form is ready', Action: 'AssertVisible', Target: 'QuestionField' },
    { Description: 'Enter date', Action: 'Fill', Target: 'DateField', Value: '${data:Date}' },
    { Description: 'Enter county', Action: 'Fill', Target: 'CountyField', Value: '${data:County}' },
    { Description: 'Enter submitted by', Action: 'Fill', Target: 'NameField', Value: '${data:Name}' },
    { Description: 'Enter telephone', Action: 'Fill', Target: 'TelephoneField', Value: '${data:Telephone}' },
    { Description: 'Enter question', Action: 'Fill', Target: 'QuestionField', Value: '${data:Question}' },
    { Description: 'Verify entered question', Action: 'AssertValue', Target: 'QuestionField', Expected: '${data:Question}' },
    { Description: 'Submit form', Action: 'Click', Target: 'SubmitButton' },
    { Description: 'Confirm submission', Action: 'AssertText', Target: 'Confirmation', Expected: 'Request submitted' },
  ];
  document.Steps = steps.map((step, index) => ({
    Scenario: 'PolicyClarification', Step: String(index + 1), ...step, Screenshot: 'After', Enabled: 'true',
  }));
  return document;
}

export const demoHtml = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Policy clarification demo</title>
<style>body{font:18px system-ui;max-width:680px;margin:3rem auto}label{display:block;margin:1rem 0}input,textarea{display:block;width:100%;padding:.4rem}button{padding:.7rem 2rem}</style>
</head><body><h1>Policy clarification</h1>
<form id="request">
<label>Date<input name="date" required></label>
<label>County<input name="county" required></label>
<label>Submitted by<input name="name" required></label>
<label>Telephone<input name="telephone" required></label>
<label>Question<textarea name="question" required></textarea></label>
<button type="submit">Submit</button></form>
<p role="status" data-testid="confirmation"></p>
<script>document.getElementById('request').addEventListener('submit', event => {
event.preventDefault(); document.querySelector('[data-testid="confirmation"]').textContent='Request submitted';
});</script></body></html>`;
