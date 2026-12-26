import { Fragment } from 'react';
import type { ControlGroup, Tester } from '../core/tester';

export const number = (value: number, raw: boolean) => Number.isFinite(value) ? raw ? String(value) : value.toFixed(4) : '—';
export const palette = ['#5de3cb', '#89bdff', '#ffbc82', '#dc9dff', '#d0e577', '#ff9097', '#85e1ff', '#edeceb'];

export function AxisMeters({ t, selected }: { t: Tester; selected?: ControlGroup }) {
  return <div className="axis-bars">{t.groups.map(group => {
    if (!group.axes.length || selected && group !== selected) return null;
    return <Fragment key={group.id}>
      {t.groups.length > 1 && !selected && <small>{group.name}</small>}
      {group.axes.map(i => {
        const a = t.axes[i], colour = palette[i % palette.length];
        return <div className="signal" key={i}>
          <span title={a.name}><i style={{ background: colour }}/>{a.label}</span>
          <span className="meter" role="meter" aria-label={a.name} aria-valuemin={a.low} aria-valuemax={a.high} aria-valuenow={a.value}>
            {!!a.count && <>
              <i style={{ left: a.fraction(a.min) * 100 + '%', width: (a.fraction(a.max) - a.fraction(a.min)) * 100 + '%', background: colour }}/>
              <b style={{ width: a.fraction() * 100 + '%', background: colour }}/>
            </>}
          </span>
          <code>{a.count ? number(a.value, t.source === 'USB') : '—'}</code>
          <small>{a.count ? (a.fraction() * 100).toFixed(1) + '%' : '—'}</small>
        </div>;
      })}
    </Fragment>;
  })}</div>;
}
