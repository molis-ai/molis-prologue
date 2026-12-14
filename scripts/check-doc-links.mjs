import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

function stripFencedCode(markdown) {
  return markdown.replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[ \t]*$/gm, '');
}

export function slugifyHeading(raw) {
  const plain = raw
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/[*_~]/g, '')
    .trim()
    .toLowerCase();
  return plain
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
    .replace(/ /g, '-');
}

export function extractAnchors(markdown) {
  const cleaned = stripFencedCode(markdown);
  const anchors = new Set();
  const seen = new Map();
  for (const match of cleaned.matchAll(/^#{1,6}[ \t]+(.+?)[ \t]*#*[ \t]*$/gm)) {
    const base = slugifyHeading(match[1]);
    if (!base) continue;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    anchors.add(count === 0 ? base : `${base}-${count}`);
  }
  for (const match of cleaned.matchAll(/<a\b[^>]*\b(?:id|name)=["']([^"']+)["']/gi)) {
    anchors.add(match[1].toLowerCase());
  }
  return anchors;
}

export function checkDocLinks(files) {
  const existing = files.filter(file => existsSync(file));
  const anchorCache = new Map();
  const anchorsFor = (target) => {
    let cached = anchorCache.get(target);
    if (!cached) {
      cached = extractAnchors(readFileSync(target, 'utf8'));
      anchorCache.set(target, cached);
    }
    return cached;
  };
  const broken = [];
  for (const file of existing) {
    const text = stripFencedCode(readFileSync(file, 'utf8'));
    for (const match of text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
      const link = match[1].replace(/^<|>$/g, '').split(/\s+"/)[0];
      if (/^[a-z][\w+.-]*:/i.test(link)) continue;
      const hashAt = link.indexOf('#');
      const rawPath = hashAt >= 0 ? link.slice(0, hashAt) : link;
      const rawFragment = hashAt >= 0 ? link.slice(hashAt + 1) : '';
      const pathPart = decodeURIComponent(rawPath).replace(/:\d+$/, '');
      const target = pathPart ? resolve(dirname(file), pathPart) : resolve(file);
      if (!existsSync(target)) {
        broken.push(`${file}: ${link}`);
        continue;
      }
      if (rawFragment && target.endsWith('.md') && statSync(target).isFile()) {
        const fragment = decodeURIComponent(rawFragment).toLowerCase();
        if (!anchorsFor(target).has(fragment)) {
          broken.push(`${file}: ${link} (missing anchor #${fragment})`);
        }
      }
    }
  }
  return { checked: existing.length, broken };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' })
    .split('\n')
    .filter(file => file.endsWith('.md'));
  const { checked, broken } = checkDocLinks(files);
  if (broken.length) throw new Error(`Broken local document links:\n${broken.join('\n')}`);
  console.log(`Checked relative links and anchors in ${checked} live documents.`);
}
