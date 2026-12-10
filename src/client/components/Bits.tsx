import { skillInfo, categoryName } from '../../shared/rules.ts';
import type { Position } from '../../shared/types.ts';

export function Skill({ name, kind }: { name: string; kind?: 'gained' | 'injury' }) {
  const info = skillInfo(name);
  const title = info ? `${info.category ? `[${categoryName(info.category)}] ` : info.trait ? '[Trait] ' : ''}${info.summary}` : name;
  return <span className={`skill${kind ? ` ${kind}` : ''}`} title={title}>{name}</span>;
}

export function Skills({ list, kind }: { list: string[]; kind?: 'gained' | 'injury' }) {
  return <>{list.map((s, i) => <Skill key={`${s}-${i}`} name={s} kind={kind} />)}</>;
}

export function Statline({ ma, st, ag, pa, av, delta }: { ma: number; st: number; ag: number; pa: number | null; av: number; delta?: Record<string, number> }) {
  const cls = (k: string) => (!delta || !delta[k] ? '' : delta[k] > 0 ? 'up' : 'down');
  return (
    <span className="statline">
      <span className={cls('MA')}>{ma}</span>
      <span className={cls('ST')}>{st}</span>
      <span className={cls('AG')}>{ag}+</span>
      <span className={cls('PA')}>{pa == null ? '–' : `${pa}+`}</span>
      <span className={cls('AV')}>{av}+</span>
    </span>
  );
}

export function StatHeader() {
  return (
    <span className="statline muted" style={{ fontSize: '0.75rem' }}>
      <span>MA</span><span>ST</span><span>AG</span><span>PA</span><span>AV</span>
    </span>
  );
}

export function PositionStats({ p }: { p: Position }) {
  return <Statline ma={p.ma} st={p.st} ag={p.ag} pa={p.pa} av={p.av} />;
}

export const cats = (c: string[]) => c.join('');
