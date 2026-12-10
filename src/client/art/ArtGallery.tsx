import type { ReactNode } from 'react';
import './art.css';
import { Crest, Emblem, ROSTER_COLORS, ROSTER_IDS } from './Crest.tsx';
import { SpikedBall } from './Football.tsx';
import { BannerRibbon, HeroArt, PitchStrip } from './HeroArt.tsx';
import { ICONS } from './Icons.tsx';

/** Preview of all art assets at /art (no login needed). */

const GALLERY_CSS = `
.ag { min-height: 100vh; background: var(--ink); color: var(--parchment); font-family: var(--font-body); padding-bottom: 60px; }
.ag h2 { font-family: var(--font-display); font-weight: 400; font-size: 2rem; margin: 0 0 4px; color: var(--gold); letter-spacing: .02em; }
.ag-sec { max-width: 1320px; margin: 0 auto; padding: 28px 20px 8px; }
.ag-row { display: flex; flex-wrap: wrap; gap: 18px; align-items: flex-end; margin-top: 14px; }
.ag-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(118px, 1fr)); gap: 14px; margin-top: 14px; }
.ag-cell { display: flex; flex-direction: column; align-items: center; gap: 6px; text-align: center; font: 600 12px/1.2 var(--font-label); letter-spacing: .06em; text-transform: uppercase; color: var(--parchment-2); }
.ag-panel { padding: 18px; margin-top: 14px; }
.ag-icons { display: grid; grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); gap: 10px; }
.ag-icon { display: flex; flex-direction: column; align-items: center; gap: 4px; font: 600 10px/1.1 var(--font-label); text-transform: uppercase; letter-spacing: .05em; }
.ag-icon > div { display: flex; gap: 8px; align-items: center; }
.ag-swatch { height: 150px; display: flex; align-items: center; justify-content: center; font: 600 15px var(--font-label); letter-spacing: .08em; text-transform: uppercase; }
.ag-swatches { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 18px; margin-top: 14px; }
.ag-colors { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
.ag-color { width: 110px; font: 600 11px var(--font-label); text-transform: uppercase; }
.ag-color span { display: block; height: 44px; border: 2px solid #000; margin-bottom: 4px; }
`;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="ag-sec">
      <h2>{title}</h2>
      <PitchStrip />
      {children}
    </section>
  );
}

const ODD: Array<[string, string, string]> = [
  ['orc', '#e8e0c8', '#c41e1e'],
  ['dwarf', '#f0c419', '#111111'],
  ['skaven', '#6a1b9a', '#ff9800'],
  ['human', '#ffffff', '#ffffff'],
  ['vampire', '#0e7c86', '#e6c229'],
  ['halfling', '#ff69b4', '#40e0d0'],
  ['no-such-team', '#333333', '#8f1414'],
];

const PALETTE = ['--ink', '--iron', '--iron-2', '--parchment', '--parchment-2', '--blood', '--blood-bright', '--gold', '--brass', '--turf', '--turf-dark', '--chalk'];

export default function ArtGallery() {
  const icons = Object.entries(ICONS);
  return (
    <div className="ag">
      <style>{GALLERY_CSS}</style>
      <HeroArt height={340} title="Floodlit stadium" />
      <div className="ag-sec" style={{ textAlign: 'center', marginTop: -36, position: 'relative' }}>
        <BannerRibbon style={{ fontSize: 'clamp(1.8rem, 5vw, 3.2rem)' }}>The Sevens League</BannerRibbon>
        <div style={{ marginTop: 18 }}>
          <BannerRibbon style={{ fontSize: '1.4rem' }}>Teams</BannerRibbon>
        </div>
      </div>

      <Section title="Spiked ball">
        <div className="ag-row">
          {[20, 28, 40, 64, 96, 160].map((s) => (
            <div key={s} className="ag-cell">
              <SpikedBall size={s} />
              {s}px
            </div>
          ))}
          <div className="ag-cell tex-iron" style={{ padding: '8px 14px', flexDirection: 'row', fontFamily: 'var(--font-display)', fontSize: 24, textTransform: 'none', color: 'var(--gold)' }}>
            <SpikedBall size={28} /> Sevens League
          </div>
        </div>
      </Section>

      <Section title="Team crests (96px)">
        <div className="ag-grid">
          {ROSTER_IDS.map((id) => (
            <div key={id} className="ag-cell">
              <Crest rosterId={id} size={96} title={id} />
              {id}
            </div>
          ))}
        </div>
      </Section>

      <Section title="Small crests (32px / 24px)">
        <div className="ag-row" style={{ gap: 8 }}>
          {ROSTER_IDS.map((id) => (
            <Crest key={id} rosterId={id} size={32} />
          ))}
        </div>
        <div className="ag-row" style={{ gap: 6 }}>
          {ROSTER_IDS.map((id) => (
            <Crest key={id} rosterId={id} size={24} />
          ))}
        </div>
        <div className="ag-row tex-parchment ag-panel" style={{ gap: 8 }}>
          {ROSTER_IDS.map((id) => (
            <Crest key={id} rosterId={id} size={40} />
          ))}
        </div>
      </Section>

      <Section title="Odd colours and big">
        <div className="ag-row">
          {ODD.map(([id, p, s]) => (
            <div key={id + p} className="ag-cell">
              <Crest rosterId={id} primary={p} secondary={s} size={96} />
              {id}
            </div>
          ))}
          <Crest rosterId="khorne" size={200} />
          <Crest rosterId="high-elf" size={200} />
        </div>
      </Section>

      <Section title="Bare emblems">
        <div className="ag-row tex-iron ag-panel" style={{ gap: 10 }}>
          {ROSTER_IDS.map((id) => (
            <Emblem key={id} rosterId={id} size={48} color={ROSTER_COLORS[id] ? 'var(--gold)' : undefined} />
          ))}
        </div>
      </Section>

      <Section title="Icons">
        <div className="tex-iron ag-panel rivets ag-icons" style={{ color: 'var(--gold)' }}>
          {icons.map(([name, Icon]) => (
            <div key={name} className="ag-icon">
              <div>
                <Icon size={24} />
                <Icon size={48} />
              </div>
              {name.replace('Icon', '')}
            </div>
          ))}
        </div>
        <div className="tex-parchment ag-panel ag-icons" style={{ color: 'var(--blood)' }}>
          {icons.map(([name, Icon]) => (
            <div key={name} className="ag-icon">
              <div>
                <Icon size={24} />
                <Icon size={48} />
              </div>
              {name.replace('Icon', '')}
            </div>
          ))}
        </div>
        <div className="ag-panel ag-icons" style={{ color: 'var(--parchment)', background: 'var(--iron-2)' }}>
          {icons.map(([name, Icon]) => (
            <div key={name} className="ag-icon">
              <div>
                <Icon size={16} />
                <Icon size={24} />
              </div>
              {name.replace('Icon', '')}
            </div>
          ))}
        </div>
      </Section>

      <Section title="Textures">
        <div className="ag-swatches">
          <div className="ag-swatch tex-parchment">.tex-parchment</div>
          <div className="ag-swatch tex-turf">.tex-turf</div>
          <div className="ag-swatch tex-iron">.tex-iron</div>
          <div className="ag-swatch tex-iron rivets">.tex-iron.rivets</div>
          <div className="ag-swatch tex-blood rivets">.tex-blood.rivets</div>
          <div className="ag-swatch tex-parchment frame-brass">.frame-brass</div>
          <div className="ag-swatch tex-iron frame-iron">.frame-iron</div>
          <div className="ag-swatch tex-turf" style={{ flexDirection: 'column', alignItems: 'stretch', padding: '0 20px' }}>
            <hr className="chalk-line" />
            .chalk-line
            <div className="chalk-line" />
          </div>
        </div>
        <div className="ag-colors">
          {PALETTE.map((v) => (
            <div key={v} className="ag-color">
              <span style={{ background: `var(${v})` }} />
              {v}
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
}
