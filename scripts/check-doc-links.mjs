import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\n')
  .filter(file => file.endsWith('.md') && !file.startsWith('Archive/') && !file.startsWith('grok/'));
const broken = [];
for (const file of files) {
  const text = readFileSync(file, 'utf8').replace(/```[\s\S]*?```/g, '');
  for (const match of text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
    const link = match[1].replace(/^<|>$/g, '').split(/\s+"/)[0];
    if (/^(?:[a-z][\w+.-]*:|#)/i.test(link)) continue;
    const path = decodeURIComponent(link.split('#')[0]).replace(/:\d+$/, '');
    if (path && !existsSync(resolve(dirname(file), path))) broken.push(`${file}: ${link}`);
  }
}
if (broken.length) throw new Error(`Broken local document links:\n${broken.join('\n')}`);
console.log(`Checked relative links in ${files.length} live documents.`);
