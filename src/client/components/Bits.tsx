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

const STAT_NAMES: [string, string][] = [['MA', 'Movement allowance'], ['ST', 'Strength'], ['AG', 'Agility'], ['PA', 'Passing ability'], ['AV', 'Armour value']];

/** A player's characteristics as a small labelled table: names on top, values below, with changes from the position's base marked. */
export function StatTable({ ma, st, ag, pa, av, delta, className = '' }: { ma: number; st: number; ag: number; pa: number | null; av: number; delta?: Record<string, number>; className?: string }) {
  const vals: Record<string, string> = { MA: String(ma), ST: String(st), AG: `${ag}+`, PA: pa == null ? '–' : `${pa}+`, AV: `${av}+` };
  // The change counts advances up and injuries down, whichever way the number itself moves.
  const better = (k: string) => delta?.[k] ?? 0;
  const note = (k: string) => (!delta?.[k] ? undefined : `${better(k) > 0 ? 'Improved' : 'Reduced'} from the position's base`);
  return (
    <table className={`stat-table ${className}`.trim()}>
      <thead><tr>{STAT_NAMES.map(([k, name]) => <th key={k} scope="col" title={name}><abbr title={name}>{k}</abbr></th>)}</tr></thead>
      <tbody><tr>{STAT_NAMES.map(([k]) => (
        <td key={k} className={better(k) > 0 ? 'up' : better(k) < 0 ? 'down' : undefined} title={note(k)}>{vals[k]}</td>
      ))}</tr></tbody>
    </table>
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
