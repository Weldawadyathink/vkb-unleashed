// The handbook is built from a fixed selection of this project's documentation.
// Only text, display elements and known destinations reach the renderer.
export const topics = {
  START: 'Getting started',
  'CONTROL-MAPS': 'Control maps',
  AXES: 'Axes and calibration',
  BUTTONS: 'Buttons and logic',
  DETENTS: 'Throttle detents',
  MACROS: 'Macros',
  LIGHTING: 'Lighting',
  DEVICE: 'Device settings',
  PROFILES: 'Profiles and slots',
  BINDINGS: 'Game bindings',
  V20: 'V20 controllers',
  CHECKS: 'Controller checks',
  TESTER: 'Controller tester',
  LINK: 'T-Link',
  ZLINK: 'Z-Link',
  MOBIFLIGHT: 'MobiFlight',
  FIRMWARE: 'Firmware recovery',
  FORMATS: 'Profile formats',
  STATUS: 'Compatibility',
  LINUX: 'Linux and USB',
  OFFLINE: 'Offline use',
  UPDATES: 'App updates',
};
export type Topic = keyof typeof topics;
export type GuideNode = string | {
  tag: 'p' | 'code' | 'pre' | 'strong' | 'em' | 'ol' | 'ul' | 'li' | 'table' | 'thead' | 'tbody' | 'tr' | 'th' | 'td' | 'link';
  nodes: GuideNode[];
  target?: string;
  start?: number;
};
export interface Section {
  key: string;
  topic: Topic;
  depth: number;
  title: string;
  content: GuideNode[];
}

export function plainText(nodes: GuideNode[]): string {
  return nodes.map(n => typeof n === 'string' ? n : plainText(n.nodes) +
    (['p', 'li', 'td', 'th', 'pre'].includes(n.tag) ? ' ' : '')).join('');
}

const normalized = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export function buildIndex(sections: Section[]) {
  return sections.map(section => {
    const text = plainText(section.content).replace(/\s+/g, ' ').trim();
    return { section, text, body: normalized(text), title: normalized(section.title),
      topic: normalized(topics[section.topic] + ' ' + section.topic) };
  });
}

export function searchGuides(index: ReturnType<typeof buildIndex>, query: string) {
  const phrase = normalized(query);
  if (!phrase) return [];
  const terms = [...new Set(phrase.split(' '))];
  const matches = [];
  for (const entry of index) {
    const { title, topic, body } = entry;
    let score = 0;
    for (const term of terms) {
      if (title.includes(term)) score += 8;
      else if (topic.includes(term)) score += 4;
      else if (body.includes(term)) score++;
      else { score = 0; break; }
    }
    if (!score) continue;
    if (title === phrase) score += 50;
    else if (title.includes(phrase)) score += 24;
    if (body.includes(phrase)) score += 4;
    if (entry.section.depth === 1 && topic.includes(phrase)) score += 12;
    matches.push({ ...entry, score });
  }
  return matches.sort((a, b) => b.score - a.score);
}
