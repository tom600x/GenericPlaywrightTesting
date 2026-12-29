import type { Download, Locator, Page } from '@playwright/test';
import ExcelJS from 'exceljs';
import { readFile, rm } from 'node:fs/promises';

export const downloadTypes = ['pdf', 'xlsx'] as const;
export type DownloadType = typeof downloadTypes[number];

// Report exports often start the download from a popup or new tab, so every page in the context is watched.
async function clickForDownload(page: Page, target: Locator, timeout: number): Promise<Download> {
  const context = page.context();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onDownload: (download: Download) => void = () => {};
  const listener = (download: Download) => onDownload(download);
  const watch = (opened: Page) => { opened.on('download', listener); };
  context.pages().forEach(watch);
  context.on('page', watch);
  try {
    const download = new Promise<Download>((resolve, reject) => {
      onDownload = resolve;
      timer = setTimeout(() => reject(new Error(`No file download started within ${timeout} ms.`)), timeout);
    });
    const [result] = await Promise.all([download, target.click({ timeout })]);
    return result;
  } finally {
    if (timer) clearTimeout(timer);
    context.off('page', watch);
    context.pages().forEach(opened => opened.off('download', listener));
  }
}

async function readContent(content: Buffer, type: DownloadType): Promise<{ text: string; size: string }> {
  if (type === 'pdf') {
    if (content.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('Downloaded file is not a PDF.');
    const { extractText, getDocumentProxy } = await import('unpdf');
    const { totalPages, text } = await extractText(await getDocumentProxy(new Uint8Array(content)), { mergePages: true });
    if (!text.trim()) throw new Error('Downloaded PDF contains no readable text.');
    return { text, size: `${totalPages} page(s)` };
  }
  if (content.subarray(0, 4).toString('latin1') !== 'PK\u0003\u0004') {
    throw new Error('Downloaded file is not an .xlsx workbook (legacy .xls is not supported).');
  }
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(content as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  const rows: string[] = [];
  workbook.eachSheet(sheet => sheet.eachRow(row => {
    const cells: string[] = [];
    row.eachCell(cell => { if (cell.value !== null) cells.push(cell.text); });
    if (cells.some(cell => cell.trim())) rows.push(cells.join(' '));
  }));
  // A lone row is a title or header, not data.
  if (rows.length < 2) throw new Error('Downloaded workbook contains no data rows.');
  return { text: rows.join(' '), size: `${rows.length} non-empty row(s)` };
}

/**
 * Clicks the target, waits for the file, and checks that it can be opened and has content.
 * The file is deleted afterwards because exports can contain personal data.
 */
export async function downloadAndVerify(
  page: Page, target: Locator, type: DownloadType, pattern: RegExp | undefined, filename: string, timeout: number,
): Promise<string> {
  const download = await clickForDownload(page, target, timeout);
  try {
    await download.saveAs(filename);
    const content = await readFile(filename);
    if (!content.length) throw new Error('Downloaded file is empty.');
    const { text, size } = await readContent(content, type);
    if (pattern && !pattern.test(text.replace(/\s+/g, ' ').trim())) {
      throw new Error(`Downloaded ${type} content does not match Expected /${pattern.source}/.`);
    }
    return `${type}: ${content.length} bytes, ${size}`;
  } finally {
    await rm(filename, { force: true });
    await download.delete().catch(() => {});
  }
}
