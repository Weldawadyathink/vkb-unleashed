import { describe, expect, test } from 'vitest';
import sections from 'virtual:handbook';
import { buildIndex, plainText, searchGuides, topics, type GuideNode } from './guide';
import { workspaceHelp, v20Help } from './helpTopics';
import { compileGuide } from '../../scripts/handbook';

const index = buildIndex(sections);
const keys = new Set(sections.map(s => s.key));

describe('offline help', () => {
  test('every topic, app destination and internal link resolves to one section', () => {
    expect(keys.size).toBe(sections.length);
    for (const key of [...Object.keys(topics), ...Object.values(workspaceHelp), ...v20Help]) expect(keys.has(key), key).toBe(true);
    function links(nodes: GuideNode[]) {
      for (const node of nodes) {
        if (typeof node === 'string') continue;
        if (node.target && !node.target.startsWith('https://')) expect(keys.has(node.target), node.target).toBe(true);
        links(node.nodes);
      }
    }
    for (const section of sections) links(section.content);
  });
  test('search handles punctuation and routes an exact heading to the relevant guide', () => {
    expect(searchGuides(index, '  guided CALIBRATION  ')[0].section.key).toBe('AXES#guided-calibration');
    expect(searchGuides(index, 'T-Link')[0].section.topic).toBe('LINK');
    expect(searchGuides(index, 'V20 macro')[0].section.key).toBe('V20#edit-a-v20-macro-bank');
    expect(searchGuides(index, ' .dtb ')[0].section.topic).toBe('DETENTS');
    expect(searchGuides(index, 'USB 231d').some(m => m.section.key === 'LINUX#linux-usb-access')).toBe(true);
    for (const term of ['', '.', '1234xyz', 'V20 nonexistent-guide-term']) expect(searchGuides(index, term)).toEqual([]);
  });
  test('paragraphs, numbered steps, tables and code are indexed without introducing HTML', () => {
    const data = compileGuide('START', '# First\n\n4. Look at **Step** 4\n\n|Axis|Setting|\n|--|--|\n|X|`Deadzone`|');
    expect(plainText(data[0].content)).toContain('Look at Step 4 Axis Setting X Deadzone');
    expect(data[0].content[0]).toMatchObject({ tag: 'ol', start: 4 });
    expect(() => compileGuide('START', '# Example\n\n<b>unknown</b>')).toThrow('Unsupported handbook element');
    expect(() => compileGuide('START', 'No heading')).toThrow('Missing handbook heading');
    const links = compileGuide('START', '# Links\n\n[unknown](https://example.org) and [local](AXES.md#quick-setup)')[0];
    expect(plainText(links.content)).toContain('unknown and local');
    expect(JSON.stringify(links)).not.toContain('example.org');
    expect(JSON.stringify(links)).toContain('AXES#quick-setup');
  });
});
