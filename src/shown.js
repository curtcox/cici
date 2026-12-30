/**
 * Whether a reviewer that opens its prompt as a file was shown all of it. A tool may show the start of a long file and
 * the reviewer reply anyway. Its transcript is evidence of what it saw: one JSON record per line, as Claude Code keeps them.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const linesOf = text => text.split('\n').map(l => l.trimEnd()).filter(Boolean);
/** Some tools put a line's number before it. */
const unnumbered = line => line.replace(/^\s*\d+[\t→]/, '');

/** Every line that a transcript's tools showed. A record can also hold the whole of an output that was cut, outside its message, and that wasn't seen. */
function linesShown(transcript) {
  const seen = new Set();
  for (const record of transcript.split('\n').filter(Boolean)) {
    let content;
    try { content = JSON.parse(record).message?.content; } catch { continue; }
    if (!Array.isArray(content)) continue;
    for (const { type, content: result } of content) {
      if (type !== 'tool_result') continue;
      const texts = typeof result === 'string' ? [result] : (result ?? []).map(r => r.text ?? '');
      for (const line of texts.flatMap(linesOf)) seen.add(line).add(unnumbered(line));
    }
  }
  return seen;
}

/**
 * @param {string} prompts the folder the prompts were written to @param {string} transcripts a folder with the reviewers' transcripts, at any depth
 * @returns {(name: string) => number} how much of a prompt its reviewer was shown, from 0 to 1. One reviewer has to have seen all of it.
 */
export function shownBy(prompts, transcripts) {
  const reviewers = readdirSync(transcripts, { recursive: true }).filter(f => f.endsWith('.jsonl')).map(f => linesShown(readFileSync(join(transcripts, f), 'utf8')));
  return name => {
    const file = join(prompts, `${name}.md`);
    if (!existsSync(file)) return 0;
    const wanted = [...new Set(linesOf(readFileSync(file, 'utf8')))];
    return Math.max(0, ...reviewers.map(seen => wanted.filter(l => seen.has(l)).length / wanted.length));
  };
}
