import { createElement, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowUpRight, ChevronRight, Search, X } from 'lucide-react';
import sections from 'virtual:handbook';
import { buildIndex, searchGuides, topics, type GuideNode, type Topic } from '../core/guide';
import { REPO } from './shared';
import './handbook.css';

const index = buildIndex(sections);
const destinations = new Map(sections.map(s => [s.key, s]));
const ids = Object.keys(topics) as Topic[];
type Position = { key: string; query: string; top?: number };
const topicOptions = ids.map(id => <option key={id} value={id}>{topics[id]}</option>);

function render(nodes: GuideNode[], go: (key: string) => void): ReactNode {
  return nodes.map((node, i) => {
    if (typeof node === 'string') return node;
    const children = render(node.nodes, go);
    if (node.tag === 'link') {
      const key = node.target!;
      return destinations.has(key) ? <button className="link" key={i} onClick={() => go(key)}>{children}</button> :
        <a href={key} key={i} rel="noreferrer" target="_blank">{children}<ArrowUpRight size={13}/></a>;
    }
    if (node.tag === 'table') return <div className="guide-table" key={i} tabIndex={0} role="region" aria-label="Reference table">
      <table>{children}</table>
    </div>;
    return createElement(node.tag, { key: i, start: node.start }, children);
  });
}

function excerpt(text: string, query: string) {
  const words = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const lower = text.toLowerCase();
  const first = words.sort((a, b) => b.length - a.length).find(w => lower.includes(w));
  const offset = first ? lower.indexOf(first) : 0;
  const start = offset > 54 ? text.lastIndexOf(' ', offset - 30) + 1 : 0;
  const sample = text.slice(start, start + 158);
  return <>{start > 0 && '…'}{first ? <>{text.slice(start, offset)}<mark>{text.slice(offset, offset + first.length)}</mark>
    {text.slice(offset + first.length, start + 158)}</> : sample}{text.length > start + sample.length && '…'}</>;
}

export default function Handbook({ start }: { start: string }) {
  const [place, set] = useState<Position>({ key: start, query: '' });
  const history = useRef<Position[]>([]);
  const area = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const topicList = useRef<HTMLElement>(null);
  const { key, query } = place;
  const current = destinations.get(key) ?? sections[0];
  const topic = current.topic;
  const [reading, read] = useState(current.key);
  const article = useMemo(() => sections.filter(s => s.topic === topic), [topic]);
  const results = useMemo(() => searchGuides(index, query), [query]);
  const searching = !!query.trim();
  const first = useRef(true);
  const go = (next: string) => {
    history.current = [...history.current.slice(-39), { key: reading, query, top: area.current!.scrollTop }];
    set({ key: next, query: '' });
  };

  useLayoutEffect(() => {
    const root = area.current!;
    const headings = Array.from(root.querySelectorAll<HTMLElement>('h3[data-section]'));
    const heading = headings.find(h => h.dataset.section === current.key);
    read(current.key);
    if (place.top !== undefined) root.scrollTop = place.top;
    else if (heading && current.depth > 1) root.scrollTop = heading.offsetTop - 10;
    else root.scrollTop = 0;
    if (first.current) {
      if (window.matchMedia('(pointer: fine)').matches) search.current?.focus({ preventScroll: true });
      first.current = false;
    } else if (searching) search.current?.focus({ preventScroll: true });
    else if (document.activeElement !== search.current) heading?.focus({ preventScroll: true });
    if (searching) return;
    // A programmatic jump can stop short near the end of the chapter.
    // Track subsequent manual scrolling without overriding that choice.
    let previous = root.scrollTop;
    let frame = 0;
    const scroll = () => {
      if (frame || previous === root.scrollTop) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        previous = root.scrollTop;
        const above = headings.filter(h => h.offsetTop < previous + 32);
        const visible = above[above.length - 1] ?? headings[0];
        if (visible) read(visible.dataset.section!);
      });
    };
    root.addEventListener('scroll', scroll);
    return () => {
      root.removeEventListener('scroll', scroll);
      cancelAnimationFrame(frame);
    };
  }, [place, current, searching]);
  useLayoutEffect(() => {
    const list = topicList.current!;
    const item = list.querySelector<HTMLElement>('[aria-current]')!;
    if (item.offsetTop < list.scrollTop || item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = item.offsetTop - list.clientHeight / 2;
    }
  }, [topic]);

  return <div className="handbook">
    <div className="guide-search">
      <button className="icon-btn" aria-label="Back in help" disabled={!history.current.length} onClick={() => set(history.current.pop()!)}><ArrowLeft/></button>
      <div><Search size={18}/><input type="text" ref={search} aria-label="Search help" maxLength={100} autoComplete="off" spellCheck={false}
        placeholder="Search help, e.g. calibration" value={query} onChange={e => set({ key, query: e.target.value })}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter' && results.length) { e.preventDefault(); go(results[0].section.key); }
          if (e.key === 'Escape' && query) { e.preventDefault(); e.stopPropagation(); set({ key, query: '' }); }
        }}/>
        {query && <button className="icon-btn" aria-label="Clear search" onClick={() => { set({ key, query: '' }); search.current?.focus(); }}><X size={16}/></button>}
      </div>
    </div>
    <div className="guide-panes">
      <nav ref={topicList} aria-label="Help topics">
        {ids.map(id => <button key={id} aria-current={id === topic ? 'page' : undefined} onClick={() => go(id)}>{topics[id]}</button>)}
      </nav>
      <div className="guide-reader">
        {!searching && <div className="guide-contents">
          <select aria-label="Help topic" value={topic} onChange={e => go(e.target.value)}>{topicOptions}</select>
          <select aria-label="Jump to section" value={reading} onChange={e => go(e.target.value)}>
            {article.map(s => <option value={s.key} key={s.key}>{s.depth === 1 ? 'Overview' : s.title}</option>)}
          </select>
        </div>}
        <div className="guide-scroll" ref={area} role="region" aria-label={searching ? 'Help results' : 'Help article'} tabIndex={0}>
          {searching ? <>
            <p role="status">{results.length === 1 ? '1 matching section' : results.length + ' matching sections'}</p>
            {!results.length && <p>Try a shorter term, a file extension or the name of a tool.</p>}
            {results.map(({ section: s, text }) => <button className="guide-result" key={s.key} onClick={() => go(s.key)}>
              <span className="eyebrow">{topics[s.topic]}</span>
              <strong>{s.title}<ChevronRight size={15}/></strong>
              {text && <span>{excerpt(text, query)}</span>}
            </button>)}
          </> : article.map(s => <section key={s.key}>
            <h3 className={'level-' + s.depth} tabIndex={-1} data-section={s.key} data-current={s.key === reading || undefined}>{s.title}</h3>
            {render(s.content, go)}
          </section>)}
        </div>
      </div>
    </div>
    <footer>
      <a href={REPO + '/tree/master/docs'} target="_blank" rel="noreferrer">Online references<ArrowUpRight size={14}/></a>
      <a href="https://weldawadyathink.github.io/vkb-unleashed/guide/guide.html" target="_blank" rel="noreferrer">Pilot’s guide<ArrowUpRight size={14}/></a>
      <a href={REPO + '/issues'} target="_blank" rel="noreferrer">Report an issue<ArrowUpRight size={14}/></a>
    </footer>
  </div>;
}
