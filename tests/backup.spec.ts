import {readFileSync} from 'node:fs';
import {expect, test} from '@playwright/test';

test('exports saved projects and imports them without overwriting', async ({page}) => {
  await page.goto('http://127.0.0.1:5173/');
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const r = indexedDB.open('glyph-studio', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('projects', {keyPath: 'id'});
    r.onsuccess = () => {
      const db = r.result, tx = db.transaction('projects', 'readwrite');
      tx.objectStore('projects').put({id: 'one', name: 'Art', updatedAt: 1, settings: {}, source: new Blob(['img'], {type: 'image/png'}), mask: new ImageData(2, 2)});
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }));
  const download = page.waitForEvent('download');
  await page.getByRole('button', {name: 'Export projects'}).press('Enter');
  const backup = readFileSync(await (await download).path());
  const input = page.getByLabel('Choose a project backup file');
  await input.setInputFiles({name: 'backup.json', mimeType: 'application/json', buffer: backup});
  await expect(page.getByRole('status').filter({hasText: 'Imported 1 project.'})).toBeVisible();
  const stored = await page.evaluate(() => new Promise<{id: string; text: string; mask: number}[]>(resolve => {
    const r = indexedDB.open('glyph-studio', 1);
    r.onsuccess = () => {
      const q = r.result.transaction('projects').objectStore('projects').getAll();
      q.onsuccess = async () => resolve(await Promise.all(q.result.map(async p => ({id: p.id, text: await p.source.text(), mask: p.mask.data.length}))));
    };
  }));
  expect(stored).toHaveLength(2);
  expect(new Set(stored.map(p => p.id)).size).toBe(2);
  expect(stored.map(p => [p.text, p.mask])).toEqual([['img', 16], ['img', 16]]);
  await input.setInputFiles({name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{')});
  await expect(page.getByRole('alert')).toHaveText('This file is not valid JSON.');
});
