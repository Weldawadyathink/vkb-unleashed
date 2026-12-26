import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { marked, type Token, type MarkedToken, type Tokens } from 'marked';
import type { Plugin } from 'vite';
import { plainText, topics, type GuideNode, type Section, type Topic } from '../src/core/guide.ts';

// Parse repository docs at build time. Do not ship an HTML parser or render raw
// HTML. Unsupported markup fails the build so a warning cannot silently vanish.
const external = new Set([
  'https://vkbsimcontrollers.com/pages/downloads',
  'https://github.com/Weldawadyathink/vkb-unleashed/releases',
  'https://github.com/Weldawadyathink/vkb-unleashed/issues',
]);
function destination(href: string, topic: Topic) {
  if (external.has(href)) return href;
  if (href.startsWith('#')) return topic + href;
  const match = /^([A-Z0-9-]+)\.md(#.*)?$/.exec(href);
  if (match && Object.hasOwn(topics, match[1])) return match[1] + (match[2] ?? '');
  // Show reference labels for online citations and source code. The original
  // links remain available through the project documentation on GitHub.
  return undefined;
}

function nodes(tokens: Token[], topic: Topic): GuideNode[] {
  const result: GuideNode[] = [];
  for (const token of tokens) {
    const t = token as MarkedToken;
    switch (t.type) {
      case 'space': break;
      case 'text':
        if (t.tokens) result.push(...nodes(t.tokens, topic));
        else result.push(t.text);
        break;
      case 'escape': result.push(t.text); break;
      case 'strong': case 'em': case 'paragraph': case 'list_item':
        result.push({ tag: t.type === 'paragraph' ? 'p' : t.type === 'list_item' ? 'li' : t.type,
          nodes: nodes(t.tokens, topic) });
        break;
      case 'link': {
        const target = destination(t.href, topic);
        const label = nodes(t.tokens, topic);
        if (target) result.push({ tag: 'link', target, nodes: label });
        else result.push(...label);
        break;
      }
      case 'code': case 'codespan':
        result.push({ tag: t.type === 'code' ? 'pre' : 'code', nodes: [t.text] });
        break;
      case 'list':
        result.push({ tag: t.ordered ? 'ol' : 'ul', start: t.ordered && t.start !== 1 ? Number(t.start) : undefined,
          nodes: nodes(t.items, topic) });
        break;
      case 'table': {
        const row = (cells: Tokens.TableCell[], tag: 'td' | 'th'): GuideNode =>
          ({ tag: 'tr', nodes: cells.map(cell => ({ tag, nodes: nodes(cell.tokens, topic) })) });
        result.push({ tag: 'table', nodes: [
          { tag: 'thead', nodes: [row(t.header, 'th')] },
          { tag: 'tbody', nodes: t.rows.map(cells => row(cells, 'td')) },
        ] });
        break;
      }
      default: throw new Error('Unsupported handbook element in ' + topic + ' · ' + t.type);
    }
  }
  return result;
}

export function compileGuide(topic: Topic, markdown: string) {
  const sections: Section[] = [];
  let current: Section | undefined;
  for (const token of marked.lexer(markdown)) {
    if (token.type === 'heading') {
      const heading = token as Tokens.Heading;
      const title = plainText(nodes(heading.tokens, topic));
      const slug = title.toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, '').replaceAll(' ', '-');
      const key = heading.depth === 1 ? topic : topic + '#' + slug;
      current = { topic, key, title, depth: heading.depth, content: [] };
      sections.push(current);
    } else if (current) current.content.push(...nodes([token], topic));
    else if (token.type !== 'space') throw new Error('Missing handbook heading in ' + topic);
  }
  if (sections[0]?.depth !== 1) throw new Error('Missing handbook title in ' + topic);
  return sections;
}

export function handbook(): Plugin {
  const id = '\0virtual:handbook';
  let root: string;
  return {
    name: 'vkb-handbook',
    configResolved(config) { root = resolve(config.root, '../docs'); },
    resolveId(source) { if (source === id.slice(1)) return id; },
    async load(source) {
      if (source !== id) return;
      const guides = await Promise.all((Object.keys(topics) as Topic[]).map(async topic => {
        const file = resolve(root, topic + '.md');
        this.addWatchFile(file);
        return compileGuide(topic, await readFile(file, 'utf8'));
      }));
      return 'export default ' + JSON.stringify(guides.flat());
    },
  };
}
