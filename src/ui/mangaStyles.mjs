/**
 * Bold Manga-Panel & Comic-Burst Visual Design System (v17.0 — Plate 06 Parity).
 * FighterZ / Persona 5 inspired:
 *  - Thick 3px solid #080a10 jet-black manga ink borders + hard comic drop shadows
 *  - Guaranteed opaque rgba(9, 13, 24, 0.94) obsidian-slate panels w/ halftone dot overlay
 *  - Razor-sharp -10deg Dragon Ball Orange (#f97316), SSJ Gold (#fde047) & Cyan (#38bdf8) slashes
 *  - Kinetic spring hover bursts, full :focus-visible KB/Gamepad rings & 390x844 mobile rules
 * Zero Unicode emojis anywhere.
 */

export const MANGA_TOKENS = Object.freeze({
  ink: '#080a10',
  obsidian: 'rgba(9, 13, 24, 0.94)',
  obsidianSolid: '#090d18',
  slateCard: '#12192c',
  orange: '#f97316',
  gold: '#fde047',
  cyan: '#38bdf8',
  crimson: '#ef4444',
  emerald: '#22c55e',
});

export function injectMangaMenuStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('dbz-manga-v17-styles')) return;

  const style = document.createElement('style');
  style.id = 'dbz-manga-v17-styles';
  style.textContent = `
    :root {
      --manga-ink: #080a10;
      --manga-bg: rgba(9, 13, 24, 0.94);
      --manga-card: rgba(15, 22, 40, 0.96);
      --manga-orange: #f97316;
      --manga-gold: #fde047;
      --manga-cyan: #38bdf8;
      --manga-crimson: #ef4444;
      --manga-spring: cubic-bezier(0.22, 1.35, 0.36, 1);
    }

    /* === MANGA BACKDROP SHELL (ZERO TRANSPARENT TEXT BLEED!) === */
    .manga-overlay {
      position: fixed; inset: 0; z-index: 45; pointer-events: none;
      display: flex; align-items: stretch; font-family: var(--dbz-ui); color: #f8fafc;
      user-select: none; overflow: hidden;
    }
    .manga-overlay.stage-hub {
      background: linear-gradient(90deg, rgba(6,9,18,0.72) 0%, rgba(6,9,18,0.22) 38%, rgba(6,9,18,0.0) 56%);
    }
    .manga-overlay.stage-faceoff {
      background: radial-gradient(circle at 50% 42%, rgba(8,10,16,0.0) 34%, rgba(8,10,16,0.52) 100%);
      flex-direction: column; justify-content: space-between;
    }
    .manga-overlay.stage-saga, .manga-overlay.stage-shenron {
      background: linear-gradient(180deg, rgba(6,9,18,0.68) 0%, rgba(6,9,18,0.34) 44%, rgba(6,9,18,0.88) 100%);
      flex-direction: column; justify-content: space-between;
    }

    /* === STEP 1: LEFT SLANTED OBSIDIAN-INK MAIN MODE HUB (PLATE 06) === */
    .manga-hub-rail {
      position: relative; pointer-events: auto; width: 406px; max-width: 40vw; min-width: 320px;
      padding: 16px 38px 16px 18px; display: flex; flex-direction: column; gap: 8px;
      background-color: var(--manga-bg);
      background-image:
        radial-gradient(rgba(255,255,255,0.075) 1.2px, transparent 1.2px),
        linear-gradient(168deg, rgba(16,24,46,0.96) 0%, rgba(9,13,24,0.96) 100%);
      background-size: 9px 9px, 100% 100%;
      border-right: 4px solid var(--manga-ink);
      clip-path: polygon(0 0, 100% 0, calc(100% - 34px) 100%, 0 100%);
      box-shadow: 16px 0 40px rgba(0, 0, 0, 0.72);
      overflow-y: auto; scrollbar-width: thin;
    }
    .manga-hub-rail::after {
      content: ''; position: absolute; top: 0; right: 0; bottom: 0; width: 10px; pointer-events: none;
      background: linear-gradient(180deg, #38bdf8 0%, #fde047 26%, #f97316 64%, #fde047 88%, #38bdf8 100%);
      transform: skewX(-2.6deg); transform-origin: top right;
      border-left: 3px solid var(--manga-ink);
    }

    .manga-logo-block {
      position: relative; padding: 6px 10px 8px;
      background: linear-gradient(125deg, rgba(249,115,22,0.22), rgba(9,13,24,0.94) 68%);
      border: 3px solid var(--manga-ink);
      border-left: 6px solid var(--manga-orange);
      box-shadow: 5px 5px 0 var(--manga-ink);
      transform: skewX(-8deg);
    }
    .manga-logo-inner { transform: skewX(8deg); }
    .manga-logo-kicker {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      font-size: 9px; font-weight: 800; letter-spacing: 0.18em; color: var(--manga-cyan);
      text-transform: uppercase; margin-bottom: 2px;
    }
    .manga-ver-tag {
      padding: 1px 6px; background: var(--manga-ink); color: var(--manga-gold);
      font-family: var(--dbz-display); font-size: 9px; letter-spacing: 0.08em;
      border: 1px solid var(--manga-orange);
    }
    .manga-logo-main {
      font-family: var(--dbz-display); font-size: 27px; line-height: 0.96; letter-spacing: 0.03em;
      text-transform: uppercase; color: #fff;
      text-shadow: 3px 3px 0 var(--manga-ink), 0 0 18px rgba(249,115,22,0.55);
    }
    .manga-logo-main span {
      background: linear-gradient(180deg, #fef08a 0%, #f97316 88%);
      -webkit-background-clip: text; background-clip: text; color: transparent;
      filter: drop-shadow(2px 2px 0 var(--manga-ink));
    }

    .manga-meta-strip {
      display: flex; flex-wrap: wrap; align-items: center; gap: 5px;
      padding: 6px 9px; background: rgba(13, 19, 34, 0.96);
      border: 3px solid var(--manga-ink); box-shadow: 4px 4px 0 var(--manga-ink);
      font-size: 10px; font-weight: 800; letter-spacing: 0.06em; color: #e2e8f0;
    }
    .manga-meta-chip {
      display: inline-flex; align-items: center; gap: 4px;
      padding: 2px 6px; background: #162038; border: 2px solid var(--manga-ink);
      color: #f8fafc; font-size: 9.5px; white-space: nowrap;
    }
    .manga-meta-chip.rank { background: linear-gradient(90deg, #f97316, #fde047); color: #080a10; font-family: var(--dbz-display); }
    .manga-meta-chip.balls { border-color: #f97316; color: #fde047; }

    .manga-mode-deck { display: flex; flex-direction: column; gap: 6px; margin-top: 2px; }
    .manga-mode-btn {
      position: relative; cursor: pointer; pointer-events: auto;
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 9px 14px 9px 16px; width: 100%; text-align: left;
      background-color: var(--manga-card);
      background-image: linear-gradient(90deg, rgba(249,115,22,0.14) 0%, rgba(15,22,40,0.96) 24%);
      border: 3px solid var(--manga-ink);
      box-shadow: 5px 4px 0 var(--manga-ink);
      transform: skewX(-10deg);
      color: #f8fafc; font-family: var(--dbz-display); font-size: 14px; letter-spacing: 0.07em;
      text-transform: uppercase; transition: transform 0.16s var(--manga-spring), background 0.14s ease, box-shadow 0.14s ease;
      outline: none;
    }
    .manga-mode-btn::before {
      content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 7px;
      background: linear-gradient(180deg, #fde047 0%, #f97316 100%);
      border-right: 2px solid var(--manga-ink);
    }
    .manga-mode-btn::after {
      content: ''; position: absolute; right: 0; top: 0; bottom: 0; width: 7px;
      background: linear-gradient(180deg, #f97316 0%, #ea580c 100%);
      border-left: 2px solid var(--manga-ink);
    }
    .manga-mode-btn.cyan::before { background: linear-gradient(180deg, #7dd3fc 0%, #0284c7 100%); }
    .manga-mode-btn.cyan::after { background: #38bdf8; }
    .manga-mode-btn > span { transform: skewX(10deg); display: inline-flex; align-items: center; gap: 7px; }
    .manga-mode-sub {
      font-family: var(--dbz-ui); font-size: 9px; font-weight: 800; letter-spacing: 0.1em;
      color: #94a3b8; padding: 1px 6px; background: rgba(8,10,16,0.72); border: 1px solid rgba(255,255,255,0.16);
    }
    .manga-mode-btn:hover, .manga-mode-btn:focus-visible {
      transform: skewX(-10deg) translateX(9px) scale(1.02);
      background-image: linear-gradient(90deg, #f97316 0%, #ea580c 58%, #1e293b 100%);
      color: #ffffff; box-shadow: 8px 6px 0 var(--manga-ink), 0 0 18px rgba(249,115,22,0.5);
    }
    .manga-mode-btn:hover .manga-mode-sub, .manga-mode-btn:focus-visible .manga-mode-sub {
      background: var(--manga-ink); color: var(--manga-gold); border-color: var(--manga-gold);
    }
    .manga-mode-btn:focus-visible, .manga-cta:focus-visible, .manga-pill:focus-visible, .manga-char-card:focus-visible, .manga-zone-card:focus-visible {
      outline: 3px solid var(--manga-cyan); outline-offset: 2px;
    }

    .manga-cta {
      position: relative; cursor: pointer; pointer-events: auto;
      padding: 12px 20px; width: 100%; border: 3px solid var(--manga-ink);
      background: linear-gradient(110deg, #f97316 0%, #fde047 48%, #f97316 100%);
      color: #080a10; font-family: var(--dbz-display); font-size: 20px; letter-spacing: 0.1em;
      text-transform: uppercase; transform: skewX(-10deg);
      box-shadow: 6px 6px 0 var(--manga-ink), 0 0 24px rgba(249,115,22,0.55);
      transition: transform 0.16s var(--manga-spring), filter 0.14s ease;
    }
    .manga-cta > span { display: inline-block; transform: skewX(10deg); text-shadow: 0 1px 0 rgba(255,255,255,0.65); }
    .manga-cta:hover { transform: skewX(-10deg) translateX(6px) scale(1.03); filter: brightness(1.08); }
    .manga-cta:disabled { opacity: 0.45; cursor: not-allowed; transform: skewX(-10deg); filter: grayscale(0.5); }
    .manga-cta.sm { padding: 8px 14px; font-size: 13px; width: auto; }
    .manga-cta.sec {
      background: var(--manga-card); color: #f8fafc; border-left: 6px solid var(--manga-cyan);
      box-shadow: 4px 4px 0 var(--manga-ink); font-size: 12px; padding: 7px 14px; width: auto;
    }
    .manga-cta.sec:hover { background: #1e293b; color: var(--manga-gold); }

    /* === STEP 2: DUAL 3D FACE-OFF CUT-INS & BOTTOM MANGA DOCK === */
    .manga-faceoff-top {
      display: flex; justify-content: space-between; align-items: flex-start; gap: 12px;
      padding: 14px 18px 0; pointer-events: none;
    }
    .manga-cutin {
      pointer-events: auto; width: 320px; max-width: 38vw; padding: 9px 14px;
      background-color: var(--manga-bg);
      background-image: radial-gradient(rgba(255,255,255,0.065) 1.1px, transparent 1.1px);
      background-size: 8px 8px;
      border: 3px solid var(--manga-ink); border-left: 7px solid var(--manga-orange);
      box-shadow: 6px 6px 0 var(--manga-ink); transform: skewX(-8deg);
    }
    .manga-cutin.p2 { border-left: 3px solid var(--manga-ink); border-right: 7px solid var(--manga-cyan); text-align: right; }
    .manga-cutin-inner { transform: skewX(8deg); display: flex; flex-direction: column; gap: 5px; }
    .manga-cutin-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
    .manga-cutin.p2 .manga-cutin-head { flex-direction: row-reverse; }
    .manga-cutin-name { font-family: var(--dbz-display); font-size: 18px; letter-spacing: 0.05em; color: #fff; text-shadow: 2px 2px 0 var(--manga-ink); }
    .manga-cutin-sub { font-size: 9.5px; font-weight: 800; color: var(--manga-gold); letter-spacing: 0.1em; text-transform: uppercase; }
    .manga-stat-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 5px; font-size: 9px; font-weight: 800; color: #cbd5e1; }
    .manga-stat-track { height: 5px; background: #080a10; border: 1px solid rgba(255,255,255,0.22); overflow: hidden; margin-top: 2px; }
    .manga-stat-track > div { height: 100%; background: linear-gradient(90deg, #f97316, #fde047); }

    .manga-vs-badge {
      pointer-events: auto; display: flex; flex-direction: column; align-items: center; gap: 6px;
    }
    .manga-vs-pill {
      padding: 4px 16px; background: linear-gradient(120deg, #f97316, #fde047);
      border: 3px solid var(--manga-ink); box-shadow: 4px 4px 0 var(--manga-ink);
      transform: skewX(-12deg); font-family: var(--dbz-display); font-size: 18px; color: #080a10;
    }
    .manga-vs-pill > span { display: inline-block; transform: skewX(12deg); }

    .manga-bottom-dock {
      pointer-events: auto; margin: 0 14px 12px; padding: 10px 14px;
      background-color: var(--manga-bg);
      background-image: radial-gradient(rgba(255,255,255,0.06) 1.2px, transparent 1.2px);
      background-size: 9px 9px;
      border: 3px solid var(--manga-ink); border-top: 4px solid var(--manga-orange);
      box-shadow: 0 -8px 30px rgba(0,0,0,0.72), 6px 6px 0 var(--manga-ink);
      display: flex; flex-direction: column; gap: 8px; max-height: 46vh; overflow-y: auto;
    }
    .manga-dock-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
    .manga-sec-head {
      font-family: var(--dbz-display); font-size: 10px; letter-spacing: 0.14em; color: var(--manga-cyan);
      text-transform: uppercase; display: flex; align-items: center; justify-content: space-between; gap: 8px;
    }
    .manga-roster-strip { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; }
    .manga-char-card {
      position: relative; cursor: pointer; display: flex; flex-direction: column; align-items: center; gap: 3px;
      padding: 4px; background: #101729; border: 3px solid var(--manga-ink);
      box-shadow: 3px 3px 0 var(--manga-ink); color: #e2e8f0;
      font-family: var(--dbz-display); font-size: 9.5px; letter-spacing: 0.04em; text-transform: uppercase;
      transition: transform 0.14s var(--manga-spring), border-color 0.12s ease;
    }
    .manga-char-card img { width: 100%; height: 60px; object-fit: cover; object-position: 50% 35%; border: 2px solid var(--manga-ink); background: #080a10; display: block; }
    .manga-char-card:hover { transform: translateY(-3px); border-color: var(--manga-cyan); }
    .manga-char-card.active-p1 { background: linear-gradient(180deg, rgba(249,115,22,0.42), #101729); border-color: var(--manga-gold); color: var(--manga-gold); }
    .manga-char-card.active-p2 { border-color: var(--manga-cyan); box-shadow: 0 0 12px rgba(56,189,248,0.45), 3px 3px 0 var(--manga-ink); }
    .manga-char-tag {
      position: absolute; top: 3px; left: 3px; padding: 1px 4px; background: var(--manga-orange);
      border: 1.5px solid var(--manga-ink); color: #080a10; font-size: 8px; font-weight: 900;
    }
    .manga-char-tag.p2 { left: auto; right: 3px; background: var(--manga-cyan); }

    .manga-zone-strip { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 6px; }
    .manga-zone-card {
      cursor: pointer; padding: 5px 7px; text-align: left;
      background: #101729; border: 3px solid var(--manga-ink); border-top-width: 5px;
      box-shadow: 3px 3px 0 var(--manga-ink); color: #e2e8f0;
      font-family: var(--dbz-ui); transition: transform 0.12s var(--manga-spring);
    }
    .manga-zone-card:hover { transform: translateY(-2px); }
    .manga-zone-card.active { background: linear-gradient(135deg, rgba(249,115,22,0.34), #111a30); border-color: var(--manga-gold); }
    .manga-zone-title { font-family: var(--dbz-display); font-size: 10px; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .manga-zone-tag { font-size: 8px; font-weight: 800; color: #94a3b8; letter-spacing: 0.06em; text-transform: uppercase; }

    .manga-pill-group { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
    .manga-pill {
      cursor: pointer; padding: 5px 10px; background: #121a2f; border: 2px solid var(--manga-ink);
      box-shadow: 2px 2px 0 var(--manga-ink); transform: skewX(-8deg);
      color: #cbd5e1; font-family: var(--dbz-ui); font-size: 10px; font-weight: 800;
      letter-spacing: 0.07em; text-transform: uppercase;
    }
    .manga-pill > span { display: inline-block; transform: skewX(8deg); }
    .manga-pill.active { background: linear-gradient(120deg, #0284c7, #38bdf8); color: #080a10; border-color: #bae6fd; }
    .manga-pill.gold.active { background: linear-gradient(120deg, #f97316, #fde047); color: #080a10; border-color: #fff; }
    .manga-pill.boss.active { background: linear-gradient(120deg, #dc2626, #f97316); color: #fff; border-color: #fde047; }

    /* === STEP 3: 12-CHAPTER MANGA DAG TIMELINE & 7-BALL SHENRON SHRINE === */
    .manga-stage-bar {
      pointer-events: auto; display: flex; align-items: center; justify-content: space-between; gap: 12px;
      padding: 12px 18px; background: var(--manga-bg);
      border-bottom: 4px solid var(--manga-ink); box-shadow: 0 6px 24px rgba(0,0,0,0.65);
    }
    .manga-stage-panel {
      pointer-events: auto; margin: 12px 18px 16px; padding: 14px 16px;
      background-color: var(--manga-bg);
      background-image: radial-gradient(rgba(255,255,255,0.06) 1.2px, transparent 1.2px);
      background-size: 9px 9px;
      border: 3px solid var(--manga-ink); border-top: 5px solid var(--manga-gold);
      box-shadow: 7px 7px 0 var(--manga-ink);
      display: flex; flex-direction: column; gap: 10px; max-height: 76vh; overflow-y: auto;
    }
    .manga-dag-scroll { position: relative; overflow-x: auto; padding: 8px 4px 12px; }
    .manga-dag-scroll, .manga-stage-panel, .manga-hub-rail, .manga-bottom-dock { scrollbar-width: thin; scrollbar-color: #f97316 #080a10; }
    .manga-dag-scroll::-webkit-scrollbar, .manga-stage-panel::-webkit-scrollbar, .manga-hub-rail::-webkit-scrollbar, .manga-bottom-dock::-webkit-scrollbar { width: 8px; height: 8px; }
    .manga-dag-scroll::-webkit-scrollbar-track, .manga-stage-panel::-webkit-scrollbar-track, .manga-hub-rail::-webkit-scrollbar-track, .manga-bottom-dock::-webkit-scrollbar-track { background: #080a10; border: 1px solid #1e293b; }
    .manga-dag-scroll::-webkit-scrollbar-thumb, .manga-stage-panel::-webkit-scrollbar-thumb, .manga-hub-rail::-webkit-scrollbar-thumb, .manga-bottom-dock::-webkit-scrollbar-thumb { background: linear-gradient(90deg, #f97316, #fde047); border: 1.5px solid #080a10; }
    .manga-dag-grid {
      position: relative; display: grid; grid-template-columns: repeat(8, 172px); grid-auto-rows: 92px;
      gap: 14px 18px; min-width: max-content;
    }
    .manga-dag-svg { position: absolute; inset: 0; z-index: 0; pointer-events: none; overflow: visible; }
    .manga-node {
      position: relative; z-index: 2; cursor: pointer; padding: 7px 9px; text-align: left;
      background: #10172b; border: 3px solid var(--manga-ink); border-left: 6px solid var(--manga-cyan);
      box-shadow: 4px 4px 0 var(--manga-ink); color: #f8fafc; display: flex; flex-direction: column; justify-content: space-between;
    }
    .manga-node.whatif { border-left-color: var(--manga-gold); background: linear-gradient(135deg, #272213 0%, #10172b 62%); }
    .manga-node.boss { border-left-color: var(--manga-crimson); }
    .manga-node.active { border-color: var(--manga-gold); box-shadow: 0 0 18px rgba(253,224,71,0.45), 4px 4px 0 var(--manga-ink); transform: translateY(-2px); }
    .manga-node.locked { background: #0c1222; border-left-color: #475569; filter: saturate(0.55); }
    .manga-node.locked > div { opacity: 0.72; }

    .shenron-orb-ring { display: flex; align-items: center; justify-content: center; gap: 12px; flex-wrap: wrap; padding: 10px 0 6px; }
    .shenron-orb {
      width: 48px; height: 48px; border-radius: 50%; display: flex; align-items: center; justify-content: center;
      background: radial-gradient(circle at 34% 28%, rgba(251,191,36,0.22) 0%, #111a30 62%, #080a10 100%);
      border: 2.5px solid rgba(251,191,36,0.62);
      box-shadow: inset 0 0 10px rgba(249,115,22,0.26), 0 0 10px rgba(251,191,36,0.24), 3px 3px 0 var(--manga-ink);
    }
    .shenron-orb.lit {
      background: radial-gradient(circle at 32% 28%, #fef08a 0%, #f97316 62%, #b45309 100%);
      border: 3px solid #fef9c3; box-shadow: 0 0 20px rgba(249,115,22,0.9), 3px 3px 0 var(--manga-ink);
    }
    .shenron-wish-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
    .shenron-wish-card {
      padding: 9px 11px; background: #10172b; border: 3px solid var(--manga-ink); border-left: 5px solid var(--manga-gold);
      box-shadow: 4px 4px 0 var(--manga-ink); display: flex; flex-direction: column; justify-content: space-between; gap: 6px;
    }
    .shenron-wish-card.granted { border-left-color: #22c55e; opacity: 0.78; }

    @media (max-width: 760px) {
      .manga-hub-rail { width: 100vw; max-width: 100vw; min-width: 0; clip-path: none; padding: 14px 14px; }
      .manga-hub-rail::after { display: none; }
      .manga-faceoff-top { flex-direction: column; padding: 8px 10px 0; gap: 6px; }
      .manga-cutin { width: 100%; max-width: 100%; transform: none; }
      .manga-cutin-inner { transform: none; }
      .manga-roster-strip { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; }
      .manga-char-card { font-size: 8.5px; padding: 3px; }
      .manga-char-card img { height: 50px; }
      .manga-zone-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .shenron-wish-grid { grid-template-columns: 1fr; }
      .manga-bottom-dock { margin: 0 6px 8px; max-height: 60vh; }
    }
  `;
  document.head.appendChild(style);
}
