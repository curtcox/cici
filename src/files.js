/** Reading and writing the small files cici keeps its state in. */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

export const readJson = file => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);

/** The lines of a file of records, or none when there is no file yet. */
export const readRecords = file => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : []);
export const recordLines = records => records.map(r => `${JSON.stringify(r)}\n`).join('');

/** Replaces a file in one step, so a reader or an interrupted write never leaves half of it. */
export function replaceFile(file, text) {
  const temporary = `${file}.${process.pid}`;
  writeFileSync(temporary, text);
  renameSync(temporary, file);
}
