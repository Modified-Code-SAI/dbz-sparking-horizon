/**
 * Bold Manga-Panel & Comic-Burst Visual Design System (v18.0 — FighterZ / Persona 5 AAA Overhaul).
 *  - Sculpted metallic gold-to-orange logo with clean jet-black ink contour (ZERO hollow text-shadow clash!)
 *  - Geometry-locked diagonal energy border along the exact slanted hub rail edge (ZERO viewport-height drift!)
 *  - True CSS @keyframes choreography: staggered panel entrances, comic speedline sweep, CTA pulse & slash wipes
 *  - Zero-scroll desktop Hub hierarchy, Stage Thumbnail cards, 3v3 Squad clarity & dedicated Online Lobby styles
 *  - Guaranteed opaque rgba(9, 13, 24, 0.95) obsidian panels, full :focus-visible KB/Gamepad rings & 390x844 mobile
 * Zero Unicode emojis anywhere.
 */

export const MANGA_TOKENS = Object.freeze({
  ink: '#080a10',
  obsidian: 'rgba(9, 13, 24, 0.95)',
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
  if (document.getElementById('dbz-manga-v18-styles')) return;

  const old = document.getElementById('dbz-manga-v17-styles');
  if (old) old.remove();

  const style = document.createElement('style');
  style.id = 'dbz-manga-v18-styles';
  style.textContent = `
    :root {
      --manga-ink: #080a10;
      --manga-bg: rgba(9, 13, 24, 0.95);
      --manga-card: rgba(15, 22, 40, 0.97);
      --manga-orange: #f97316;
      --manga-gold: #fde047;
      --manga-cyan: #38bdf8;
      --manga-crimson: #ef4444;
      --manga-emerald: #22c55e;
      --manga-spring: cubic-bezier(0.22, 1.35, 0.36, 1);
    }

    /* === v18.0 KINETIC MANGA CHOREOGRAPHY KEYFRAMES === */
    @keyframes mangaPanelSlideIn {
      0% { opacity: 0; transform: skewX(-10deg) translateX(-28px); }
      100% { opacity: 1; transform: skewX(-10deg) translateX(0); }
    }
    @keyframes mangaUtilSlideIn {
      0% { opacity: 0; transform: skewX(-8deg) translateY(10px); }
      100% { opacity: 1; transform: skewX(-8deg) translateY(0); }
    }
    @keyframes mangaSlashIn {
      0% { opacity: 0; clip-path: polygon(0 0, 12% 0, 0 100%, 0 100%); }
      100% { opacity: 1; clip-path: polygon(0 0, 100% 0, 100% 100%, 0 100%); }
    }
    @keyframes mangaCutInLeft {
      0% { opacity: 0; transform: skewX(-8deg) translateX(-34px); }
      100% { opacity: 1; transform: skewX(-8deg) translateX(0); }
    }
    @keyframes mangaCutInRight {
      0% { opacity: 0; transform: skewX(-8deg) translateX(34px); }
      100% { opacity: 1; transform: skewX(-8deg) translateX(0); }
    }
    @keyframes mangaSpeedSweep {
      0% { transform: translateX(-140%) skewX(-22deg); opacity: 0; }
      25% { opacity: 0.55; }
      100% { transform: translateX(260%) skewX(-22deg); opacity: 0; }
    }
    @keyframes mangaCtaGlow {
      0%, 100% { box-shadow: 6px 6px 0 var(--manga-ink), 0 0 18px rgba(249,115,22,0.52); }
      50% { box-shadow: 6px 6px 0 var(--manga-ink), 0 0 32px rgba(253,224,71,0.88); }
    }
    @keyframes mangaStarGlint {
      0%, 100% { transform: rotate(0deg) scale(1); opacity: 0.75; }
      50% { transform: rotate(18deg) scale(1.14); opacity: 1; }
    }
    @keyframes onlineLedPulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.52; transform: scale(0.84); }
    }

    /* === MANGA BACKDROP SHELL === */
    .manga-overlay {
      position: fixed; inset: 0; z-index: 45; pointer-events: none;
      display: flex; align-items: stretch; font-family: var(--dbz-ui); color: #f8fafc;
      user-select: none; overflow: hidden;
    }
    .manga-overlay.stage-hub {
      background: linear-gradient(90deg, rgba(6,9,18,0.74) 0%, rgba(6,9,18,0.20) 38%, rgba(6,9,18,0.0) 56%);
    }
    .manga-overlay.stage-faceoff {
      background: radial-gradient(circle at 50% 42%, rgba(8,10,16,0.0) 34%, rgba(8,10,16,0.52) 100%);
      flex-direction: column; justify-content: space-between;
    }
    .manga-overlay.stage-online {
      background: linear-gradient(180deg, rgba(6,9,18,0.72) 0%, rgba(6,9,18,0.44) 45%, rgba(6,9,18,0.88) 100%);
      flex-direction: column; justify-content: flex-start;
    }
    .manga-overlay.stage-saga, .manga-overlay.stage-shenron {
      background: linear-gradient(180deg, rgba(6,9,18,0.68) 0%, rgba(6,9,18,0.34) 44%, rgba(6,9,18,0.88) 100%);
      flex-direction: column; justify-content: space-between;
    }
    .manga-stage-enter {
      animation: mangaSlashIn 0.24s cubic-bezier(0.22, 1, 0.36, 1) both;
    }

    /* === STEP 1: ZERO-SCROLL SLANTED OBSIDIAN-INK MAIN MODE HUB (GEOMETRY-LOCKED EDGE!) === */
    .manga-hub-rail {
      position: relative; pointer-events: auto; width: 410px; max-width: 39vw; min-width: 326px;
      height: 100vh; padding: 14px 44px 12px 16px; display: flex; flex-direction: column; gap: 7px;
      background-color: var(--manga-bg);
      background-image:
        radial-gradient(rgba(255,255,255,0.07) 1.2px, transparent 1.2px),
        linear-gradient(168deg, rgba(16,24,46,0.97) 0%, rgba(9,13,24,0.97) 100%);
      background-size: 9px 9px, 100% 100%;
      clip-path: polygon(0 0, 100% 0, calc(100% - 34px) 100%, 0 100%);
      box-shadow: 16px 0 40px rgba(0, 0, 0, 0.72);
      overflow-y: auto; overflow-x: hidden; scrollbar-width: thin;
    }
    /* Geometry-locked ink seam + energy slash — mathematically bound to exact rail polygon at ALL heights! */
    .manga-hub-rail::before {
      content: ''; position: absolute; inset: 0; pointer-events: none; z-index: 4;
      background: var(--manga-ink);
      clip-path: polygon(calc(100% - 14px) 0, calc(100% - 9px) 0, calc(100% - 43px) 100%, calc(100% - 48px) 100%);
    }
    .manga-hub-rail::after {
      content: ''; position: absolute; inset: 0; pointer-events: none; z-index: 5;
      background: linear-gradient(180deg, #38bdf8 0%, #fde047 26%, #f97316 62%, #fde047 86%, #38bdf8 100%);
      clip-path: polygon(calc(100% - 9px) 0, 100% 0, calc(100% - 34px) 100%, calc(100% - 43px) 100%);
    }

    /* Sculpted Metallic Logo Block (ZERO hollow text-shadow bug!) */
    .manga-logo-block {
      position: relative; padding: 7px 11px 8px; overflow: hidden; flex-shrink: 0;
      background: linear-gradient(125deg, rgba(249,115,22,0.24), rgba(9,13,24,0.96) 66%);
      border: 3px solid var(--manga-ink); border-left: 6px solid var(--manga-orange);
      box-shadow: 5px 5px 0 var(--manga-ink); transform: skewX(-8deg);
    }
    .manga-logo-glint {
      position: absolute; right: 6px; top: -6px; width: 54px; height: 54px; pointer-events: none;
      opacity: 0.78; animation: mangaStarGlint 4.2s ease-in-out infinite;
    }
    .manga-logo-inner { position: relative; z-index: 1; transform: skewX(8deg); }
    .manga-logo-kicker {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      font-size: 9px; font-weight: 800; letter-spacing: 0.18em; color: var(--manga-cyan);
      text-transform: uppercase; margin-bottom: 2px;
    }
    .manga-ver-tag {
      padding: 1px 6px; background: var(--manga-ink); color: var(--manga-gold);
      font-family: var(--dbz-display); font-size: 9px; letter-spacing: 0.08em;
      border: 1.5px solid var(--manga-orange);
    }
    .manga-logo-main {
      font-family: var(--dbz-display); font-size: 26px; line-height: 0.98; letter-spacing: 0.03em;
      text-transform: uppercase; display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 7px;
      isolation: isolate;
    }
    .manga-logo-top {
      color: #ffffff;
      -webkit-text-stroke: 1.4px var(--manga-ink);
      paint-order: stroke fill;
      filter: drop-shadow(3px 3px 0 var(--manga-ink));
    }
    .manga-logo-accent {
      position: relative; display: inline-block; text-shadow: none;
      background: linear-gradient(180deg, #fffbeb 0%, #fde047 36%, #f97316 82%, #ea580c 100%);
      -webkit-background-clip: text; background-clip: text; color: transparent;
    }
    .manga-logo-accent::before {
      content: attr(data-text); position: absolute; inset: 0; z-index: -1;
      color: var(--manga-ink); -webkit-text-stroke: 5px var(--manga-ink);
      text-shadow: 3px 3px 0 var(--manga-ink), 0 0 18px rgba(249,115,22,0.58);
      pointer-events: none;
    }

    .manga-meta-strip {
      display: flex; flex-wrap: wrap; align-items: center; gap: 4px; flex-shrink: 0;
      padding: 5px 8px; background: rgba(13, 19, 34, 0.97);
      border: 2.5px solid var(--manga-ink); box-shadow: 4px 4px 0 var(--manga-ink);
      font-size: 9.5px; font-weight: 800; letter-spacing: 0.05em; color: #e2e8f0;
    }
    .manga-meta-chip {
      display: inline-flex; align-items: center; gap: 4px;
      padding: 1.5px 5.5px; background: #162038; border: 1.5px solid var(--manga-ink);
      color: #f8fafc; font-size: 9px; white-space: nowrap;
    }
    .manga-meta-chip.rank { background: linear-gradient(90deg, #f97316, #fde047); color: #080a10; font-family: var(--dbz-display); }
    .manga-meta-chip.balls { border-color: #f97316; color: #fde047; }

    /* Primary 5-Mode Deck + Staggered Entrance & Speedline Hover Sweep */
    .manga-mode-deck { display: flex; flex-direction: column; gap: 6px; margin-top: 1px; flex-shrink: 0; }
    .manga-mode-btn {
      position: relative; cursor: pointer; pointer-events: auto; overflow: hidden;
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 9px 14px 9px 15px; width: 100%; text-align: left;
      background-color: var(--manga-card);
      background-image: linear-gradient(90deg, rgba(249,115,22,0.16) 0%, rgba(15,22,40,0.97) 26%);
      border: 3px solid var(--manga-ink); box-shadow: 5px 4px 0 var(--manga-ink);
      transform: skewX(-10deg); color: #f8fafc;
      font-family: var(--dbz-display); font-size: 13.5px; letter-spacing: 0.065em; text-transform: uppercase;
      transition: transform 0.16s var(--manga-spring), background 0.14s ease, box-shadow 0.14s ease;
      outline: none;
      animation: mangaPanelSlideIn 0.28s var(--manga-spring) calc(var(--stagger, 0) * 42ms) both;
    }
    .manga-mode-btn::before {
      content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 7px;
      background: linear-gradient(180deg, #fde047 0%, #f97316 100%);
      border-right: 2px solid var(--manga-ink);
    }
    .manga-mode-btn::after {
      content: ''; position: absolute; top: 0; bottom: 0; left: 0; width: 42%; pointer-events: none;
      background: linear-gradient(90deg, transparent, rgba(255,255,255,0.28), transparent);
      transform: translateX(-140%) skewX(-22deg); opacity: 0;
    }
    .manga-mode-btn.cyan {
      background-image: linear-gradient(90deg, rgba(56,189,248,0.18) 0%, rgba(15,22,40,0.97) 28%);
    }
    .manga-mode-btn.cyan::before { background: linear-gradient(180deg, #7dd3fc 0%, #0284c7 100%); }
    .manga-mode-btn > span { position: relative; z-index: 1; transform: skewX(10deg); display: inline-flex; align-items: center; gap: 6px; }
    .manga-mode-sub {
      font-family: var(--dbz-ui); font-size: 8.5px; font-weight: 800; letter-spacing: 0.09em;
      color: #cbd5e1; padding: 1px 6px; background: rgba(8,10,16,0.78); border: 1px solid rgba(255,255,255,0.16);
    }
    .manga-mode-btn:hover, .manga-mode-btn:focus-visible {
      transform: skewX(-10deg) translateX(9px) scale(1.02);
      background-image: linear-gradient(90deg, #f97316 0%, #ea580c 58%, #1e293b 100%);
      color: #ffffff; box-shadow: 8px 6px 0 var(--manga-ink), 0 0 18px rgba(249,115,22,0.52);
    }
    .manga-mode-btn.cyan:hover, .manga-mode-btn.cyan:focus-visible {
      background-image: linear-gradient(90deg, #0284c7 0%, #0ea5e9 54%, #1e293b 100%);
      box-shadow: 8px 6px 0 var(--manga-ink), 0 0 18px rgba(56,189,248,0.52);
    }
    .manga-mode-btn:hover::after, .manga-mode-btn:focus-visible::after {
      animation: mangaSpeedSweep 0.48s ease-out;
    }
    .manga-mode-btn:hover .manga-mode-sub, .manga-mode-btn:focus-visible .manga-mode-sub {
      background: var(--manga-ink); color: var(--manga-gold); border-color: var(--manga-gold);
    }

    /* Compact Secondary Utility Bar (TRAINING DOJO / SHENRON / OPTIONS — Zero Scroll!) */
    .manga-util-bar {
      display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; flex-shrink: 0;
    }
    .manga-util-btn {
      position: relative; cursor: pointer; pointer-events: auto; overflow: hidden;
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px;
      padding: 6px 5px; background: #10172b; border: 2.5px solid var(--manga-ink);
      border-bottom: 3.5px solid var(--manga-cyan); box-shadow: 3px 3px 0 var(--manga-ink);
      transform: skewX(-8deg); color: #e2e8f0; text-align: center;
      font-family: var(--dbz-display); font-size: 9.5px; letter-spacing: 0.05em; text-transform: uppercase;
      transition: transform 0.14s var(--manga-spring), background 0.14s ease, color 0.14s ease;
      animation: mangaUtilSlideIn 0.26s var(--manga-spring) 0.22s both;
    }
    .manga-util-btn.gold { border-bottom-color: var(--manga-gold); }
    .manga-util-btn > span { transform: skewX(8deg); white-space: nowrap; }
    .manga-util-sub { font-family: var(--dbz-ui); font-size: 7.5px; font-weight: 800; color: #94a3b8; letter-spacing: 0.07em; }
    .manga-util-btn:hover, .manga-util-btn:focus-visible {
      transform: skewX(-8deg) translateY(-2px); background: #1a2747; color: var(--manga-gold);
      box-shadow: 4px 5px 0 var(--manga-ink), 0 0 12px rgba(56,189,248,0.4);
    }
    .manga-util-btn:hover .manga-util-sub { color: #e0f2fe; }

    /* Dynamic Hover Mode Description Banner */
    .manga-mode-desc {
      flex-shrink: 0; min-height: 36px; padding: 5px 9px;
      background: rgba(10, 15, 28, 0.96); border: 2px solid var(--manga-ink);
      border-left: 4px solid var(--manga-gold); box-shadow: 3px 3px 0 var(--manga-ink);
      display: flex; flex-direction: column; justify-content: center; gap: 1px;
    }
    .manga-mode-desc-title {
      font-family: var(--dbz-display); font-size: 9px; letter-spacing: 0.12em; color: var(--manga-gold); text-transform: uppercase;
    }
    .manga-mode-desc-body {
      font-size: 9.5px; font-weight: 700; color: #cbd5e1; line-height: 1.2;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }

    .manga-mode-btn:focus-visible, .manga-util-btn:focus-visible, .manga-cta:focus-visible,
    .manga-pill:focus-visible, .manga-char-card:focus-visible, .manga-zone-card:focus-visible, .manga-node:focus-visible {
      outline: 3px solid var(--manga-cyan); outline-offset: 2px;
    }

    .manga-cta {
      position: relative; cursor: pointer; pointer-events: auto; overflow: hidden; flex-shrink: 0;
      padding: 11px 20px; width: 100%; border: 3px solid var(--manga-ink);
      background: linear-gradient(110deg, #f97316 0%, #fde047 48%, #f97316 100%);
      color: #080a10; font-family: var(--dbz-display); font-size: 19px; letter-spacing: 0.1em;
      text-transform: uppercase; transform: skewX(-10deg);
      box-shadow: 6px 6px 0 var(--manga-ink), 0 0 22px rgba(249,115,22,0.55);
      transition: transform 0.16s var(--manga-spring), filter 0.14s ease;
    }
    .manga-cta.pulse { animation: mangaCtaGlow 2.4s ease-in-out infinite; }
    .manga-cta::after {
      content: ''; position: absolute; top: 0; bottom: 0; left: 0; width: 34%; pointer-events: none;
      background: linear-gradient(90deg, transparent, rgba(255,255,255,0.55), transparent);
      transform: translateX(-140%) skewX(-22deg); opacity: 0;
    }
    .manga-cta:hover::after, .manga-cta:focus-visible::after { animation: mangaSpeedSweep 0.55s ease-out; }
    .manga-cta > span { position: relative; z-index: 1; display: inline-block; transform: skewX(10deg); text-shadow: 0 1px 0 rgba(255,255,255,0.65); }
    .manga-cta:hover { transform: skewX(-10deg) translateX(5px) scale(1.03); filter: brightness(1.08); }
    .manga-cta:disabled { opacity: 0.45; cursor: not-allowed; transform: skewX(-10deg); filter: grayscale(0.5); animation: none; }
    .manga-cta.sm { padding: 8px 14px; font-size: 13px; width: auto; }
    .manga-cta.sec {
      background: var(--manga-card); color: #f8fafc; border-left: 6px solid var(--manga-cyan);
      box-shadow: 4px 4px 0 var(--manga-ink); font-size: 11.5px; padding: 7px 13px; width: auto;
    }
    .manga-cta.sec > span { text-shadow: none; }
    .manga-cta.sec:hover { background: #1e293b; color: var(--manga-gold); }
    .manga-cta.danger {
      background: linear-gradient(110deg, #991b1b 0%, #dc2626 55%, #ef4444 100%);
      color: #ffffff; border-left: 6px solid #fca5a5; font-size: 11.5px; padding: 7px 14px; width: auto;
    }
    .manga-cta.danger > span { text-shadow: 1px 1px 0 var(--manga-ink); }

    .manga-hub-foot {
      margin-top: auto; font-size: 8.5px; font-weight: 800; letter-spacing: 0.11em;
      color: #94a3b8; padding-top: 2px; flex-shrink: 0;
    }

    /* === STEP 2: DUAL 3D FACE-OFF CUT-INS & BOTTOM MANGA DOCK === */
    .manga-faceoff-top {
      display: flex; justify-content: space-between; align-items: flex-start; gap: 12px;
      padding: 12px 18px 0; pointer-events: none;
    }
    .manga-cutin {
      pointer-events: auto; width: 320px; max-width: 38vw; padding: 9px 14px;
      background-color: var(--manga-bg);
      background-image: radial-gradient(rgba(255,255,255,0.065) 1.1px, transparent 1.1px);
      background-size: 8px 8px;
      border: 3px solid var(--manga-ink); border-left: 7px solid var(--manga-orange);
      box-shadow: 6px 6px 0 var(--manga-ink); transform: skewX(-8deg);
      animation: mangaCutInLeft 0.24s var(--manga-spring) both;
    }
    .manga-cutin.p2 {
      border-left: 3px solid var(--manga-ink); border-right: 7px solid var(--manga-cyan); text-align: right;
      animation: mangaCutInRight 0.24s var(--manga-spring) both;
    }
    .manga-cutin-inner { transform: skewX(8deg); display: flex; flex-direction: column; gap: 5px; }
    .manga-cutin-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
    .manga-cutin.p2 .manga-cutin-head { flex-direction: row-reverse; }
    .manga-cutin-name { font-family: var(--dbz-display); font-size: 18px; letter-spacing: 0.05em; color: #fff; text-shadow: 2px 2px 0 var(--manga-ink); }
    .manga-cutin-sub { font-size: 9.5px; font-weight: 800; color: var(--manga-gold); letter-spacing: 0.1em; text-transform: uppercase; }
    .manga-stat-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 5px; font-size: 9px; font-weight: 800; color: #cbd5e1; }
    .manga-stat-track { height: 5px; background: #080a10; border: 1px solid rgba(255,255,255,0.22); overflow: hidden; margin-top: 2px; }
    .manga-stat-track > div { height: 100%; background: linear-gradient(90deg, #f97316, #fde047); transition: width 0.22s ease; }

    .manga-vs-badge { pointer-events: auto; display: flex; flex-direction: column; align-items: center; gap: 6px; }
    .manga-vs-pill {
      padding: 4px 16px; background: linear-gradient(120deg, #f97316, #fde047);
      border: 3px solid var(--manga-ink); box-shadow: 4px 4px 0 var(--manga-ink);
      transform: skewX(-12deg); font-family: var(--dbz-display); font-size: 17px; color: #080a10;
    }
    .manga-vs-pill > span { display: inline-block; transform: skewX(12deg); }

    .manga-bottom-dock {
      pointer-events: auto; margin: 0 14px 10px; padding: 9px 13px;
      background-color: var(--manga-bg);
      background-image: radial-gradient(rgba(255,255,255,0.06) 1.2px, transparent 1.2px);
      background-size: 9px 9px;
      border: 3px solid var(--manga-ink); border-top: 4px solid var(--manga-orange);
      box-shadow: 0 -8px 30px rgba(0,0,0,0.72), 6px 6px 0 var(--manga-ink);
      display: flex; flex-direction: column; gap: 7px; max-height: 52vh; overflow-y: auto;
    }
    .manga-dock-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 7px; }
    .manga-sec-head {
      font-family: var(--dbz-display); font-size: 10px; letter-spacing: 0.13em; color: var(--manga-cyan);
      text-transform: uppercase; display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
    }
    .manga-squad-strip {
      display: none; align-items: center; gap: 6px; padding: 3px 8px;
      background: rgba(11, 17, 32, 0.96); border: 2px solid var(--manga-ink); border-left: 4px solid var(--manga-gold);
      font-size: 9.5px; font-weight: 800; color: #e2e8f0;
    }
    .manga-squad-strip.show { display: flex; flex-wrap: wrap; }
    .manga-squad-chip {
      padding: 1px 6px; background: #16223e; border: 1.5px solid var(--manga-ink);
      font-family: var(--dbz-display); font-size: 9px; color: #f8fafc;
    }
    .manga-squad-chip.lead { background: linear-gradient(90deg, #f97316, #fde047); color: #080a10; }

    .manga-roster-strip { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; }
    .manga-char-card {
      position: relative; cursor: pointer; display: flex; flex-direction: column; align-items: center; gap: 2px;
      padding: 3px; background: #101729; border: 3px solid var(--manga-ink);
      box-shadow: 3px 3px 0 var(--manga-ink); color: #e2e8f0;
      font-family: var(--dbz-display); font-size: 9px; letter-spacing: 0.04em; text-transform: uppercase;
      transition: transform 0.14s var(--manga-spring), border-color 0.12s ease, background 0.14s ease;
    }
    .manga-char-card img { width: 100%; height: 54px; object-fit: cover; object-position: 50% 35%; border: 2px solid var(--manga-ink); background: #080a10; display: block; }
    .manga-char-card:hover { transform: translateY(-3px); border-color: var(--manga-cyan); }
    .manga-char-card.active-p1 { background: linear-gradient(180deg, rgba(249,115,22,0.44), #101729); border-color: var(--manga-gold); color: var(--manga-gold); }
    .manga-char-card.active-squad { background: linear-gradient(180deg, rgba(245,158,11,0.24), #101729); border-color: #fb923c; color: #fde68a; }
    .manga-char-card.active-p2 { border-color: var(--manga-cyan); box-shadow: 0 0 12px rgba(56,189,248,0.48), 3px 3px 0 var(--manga-ink); }
    .manga-char-tag {
      position: absolute; top: 3px; left: 3px; padding: 1px 4px; background: var(--manga-orange);
      border: 1.5px solid var(--manga-ink); color: #080a10; font-size: 7.5px; font-weight: 900; line-height: 1.1; z-index: 2;
    }
    .manga-char-tag.lead { background: linear-gradient(90deg, #f97316, #fde047); }
    .manga-char-tag.squad { background: #fb923c; color: #080a10; }
    .manga-char-tag.p2 { left: auto; right: 3px; background: var(--manga-cyan); color: #080a10; }

    /* Stage Preview Thumbnail Cards (320x180 artwork!) */
    .manga-zone-strip { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 6px; }
    .manga-zone-card {
      position: relative; cursor: pointer; padding: 0; overflow: hidden; text-align: left; height: 64px;
      background: #101729; border: 3px solid var(--manga-ink); border-top-width: 4px;
      box-shadow: 3px 3px 0 var(--manga-ink); color: #e2e8f0;
      font-family: var(--dbz-ui); transition: transform 0.14s var(--manga-spring), border-color 0.14s ease;
    }
    .manga-zone-thumb {
      position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block;
      transition: transform 0.24s ease, filter 0.18s ease; filter: brightness(0.84) saturate(1.06);
    }
    .manga-zone-card:hover .manga-zone-thumb { transform: scale(1.08); filter: brightness(1.0); }
    .manga-zone-card.active .manga-zone-thumb { transform: scale(1.04); filter: brightness(1.04) saturate(1.14); }
    .manga-zone-scrim {
      position: absolute; inset: 0;
      background: linear-gradient(180deg, rgba(6,9,18,0.06) 0%, rgba(6,9,18,0.48) 54%, rgba(6,9,18,0.94) 100%);
    }
    .manga-zone-meta {
      position: absolute; left: 5px; right: 5px; bottom: 3px; z-index: 2;
      display: flex; flex-direction: column; gap: 0;
    }
    .manga-zone-card:hover { transform: translateY(-2px); border-color: var(--manga-cyan); }
    .manga-zone-card.active { border-color: var(--manga-gold); box-shadow: 0 0 14px rgba(253,224,71,0.48), 3px 3px 0 var(--manga-ink); }
    .manga-zone-title { font-family: var(--dbz-display); font-size: 9.5px; color: #fff; text-shadow: 1.5px 1.5px 0 #080a10; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .manga-zone-tag { font-size: 7.5px; font-weight: 800; color: #fde047; letter-spacing: 0.06em; text-transform: uppercase; text-shadow: 1px 1px 0 #080a10; }

    .manga-pill-group { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
    .manga-pill {
      cursor: pointer; padding: 5px 9px; background: #121a2f; border: 2px solid var(--manga-ink);
      box-shadow: 2px 2px 0 var(--manga-ink); transform: skewX(-8deg);
      color: #cbd5e1; font-family: var(--dbz-ui); font-size: 9.5px; font-weight: 800;
      letter-spacing: 0.07em; text-transform: uppercase; transition: background 0.12s ease, transform 0.12s ease;
    }
    .manga-pill:hover { background: #1c2947; color: #fff; }
    .manga-pill > span { display: inline-block; transform: skewX(8deg); }
    .manga-pill.active { background: linear-gradient(120deg, #0284c7, #38bdf8); color: #080a10; border-color: #bae6fd; }
    .manga-pill.gold.active { background: linear-gradient(120deg, #f97316, #fde047); color: #080a10; border-color: #fff; }
    .manga-pill.boss.active { background: linear-gradient(120deg, #dc2626, #f97316); color: #fff; border-color: #fde047; }

    /* === DEDICATED ONLINE & CO-OP LOBBY SCREEN (v18.0) === */
    .manga-online-layout {
      pointer-events: auto; flex: 1; min-height: 0; margin: 10px 16px 14px;
      display: grid; grid-template-columns: minmax(0, 1.06fr) minmax(0, 0.94fr); gap: 12px;
      align-items: stretch; overflow-y: auto;
    }
    .online-panel {
      padding: 12px 14px; background-color: var(--manga-bg);
      background-image: radial-gradient(rgba(255,255,255,0.055) 1.2px, transparent 1.2px);
      background-size: 9px 9px;
      border: 3px solid var(--manga-ink); border-top: 4px solid var(--manga-cyan);
      box-shadow: 6px 6px 0 var(--manga-ink);
      display: flex; flex-direction: column; gap: 9px; overflow-y: auto;
    }
    .online-panel.gold-top { border-top-color: var(--manga-orange); }
    .online-net-pill {
      display: inline-flex; align-items: center; gap: 7px; padding: 5px 12px;
      background: #0c1428; border: 2.5px solid var(--manga-ink); border-left: 5px solid var(--manga-cyan);
      box-shadow: 3px 3px 0 var(--manga-ink); transform: skewX(-8deg);
      font-family: var(--dbz-display); font-size: 10.5px; letter-spacing: 0.08em; color: #7dd3fc; text-transform: uppercase;
    }
    .online-net-pill > span { transform: skewX(8deg); display: inline-flex; align-items: center; gap: 7px; }
    .online-net-led {
      width: 9px; height: 9px; border-radius: 50%; background: #38bdf8;
      box-shadow: 0 0 8px #38bdf8; flex-shrink: 0;
    }
    .online-net-pill.ready { border-left-color: #22c55e; color: #86efac; }
    .online-net-pill.ready .online-net-led { background: #22c55e; box-shadow: 0 0 9px #22c55e; }
    .online-net-pill.connecting { border-left-color: #f59e0b; color: #fde047; }
    .online-net-pill.connecting .online-net-led { background: #f59e0b; box-shadow: 0 0 9px #f59e0b; animation: onlineLedPulse 1s infinite; }
    .online-net-pill.warn {
      background: #2b0f16; border-color: #ef4444; border-left: 5px solid #f97316; color: #fecaca;
    }
    .online-net-pill.warn .online-net-led { background: #ef4444; box-shadow: 0 0 10px #ef4444; animation: onlineLedPulse 0.9s infinite; }
    .online-net-pill.error { background: #2d0d14; border-left-color: #ef4444; color: #fca5a5; }
    .online-net-pill.error .online-net-led { background: #ef4444; box-shadow: 0 0 8px #ef4444; }

    .online-error-strip {
      display: none; padding: 6px 10px; background: rgba(127, 29, 29, 0.92);
      border: 2px solid var(--manga-ink); border-left: 4px solid #f87171;
      font-size: 10px; font-weight: 800; color: #fee2e2; letter-spacing: 0.05em;
    }
    .online-error-strip.show { display: block; }

    .online-action-row { display: flex; flex-wrap: wrap; gap: 7px; align-items: center; }
    .online-rooms-list {
      display: flex; flex-direction: column; gap: 6px; min-height: 92px; max-height: 220px; overflow-y: auto;
      padding: 6px; background: rgba(7, 11, 22, 0.92); border: 2px solid var(--manga-ink);
    }
    .online-room-row {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 6px 9px; background: #121b31; border: 2px solid var(--manga-ink); border-left: 4px solid var(--manga-cyan);
    }
    .online-room-info { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
    .online-room-code { font-family: var(--dbz-display); font-size: 12px; color: var(--manga-gold); letter-spacing: 0.08em; }
    .online-room-meta { font-size: 9.5px; font-weight: 800; color: #cbd5e1; text-transform: uppercase; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .online-rooms-empty { font-size: 10.5px; font-weight: 700; color: #94a3b8; text-align: center; padding: 24px 10px; }

    .online-waiting-panel {
      display: none; flex-direction: column; gap: 10px; padding: 11px 12px;
      background: linear-gradient(155deg, rgba(18, 28, 54, 0.98), rgba(9, 13, 24, 0.98));
      border: 3px solid var(--manga-ink); border-left: 6px solid var(--manga-gold);
      box-shadow: 4px 4px 0 var(--manga-ink);
    }
    .online-waiting-panel.show { display: flex; }
    .online-room-banner {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;
      padding-bottom: 8px; border-bottom: 2px solid rgba(255,255,255,0.1);
    }
    .online-code-hero {
      font-family: var(--dbz-display); font-size: 26px; letter-spacing: 0.14em; color: var(--manga-gold);
      text-shadow: 3px 3px 0 var(--manga-ink);
    }
    .online-matchup-grid {
      display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); gap: 8px; align-items: center;
    }
    .online-slot-card {
      display: flex; align-items: center; gap: 8px; padding: 7px 8px;
      background: #0d1428; border: 2px solid var(--manga-ink); border-left: 4px solid var(--manga-orange);
    }
    .online-slot-card.guest { border-left-color: var(--manga-cyan); }
    .online-slot-card.ready { border-color: #22c55e; }
    .online-slot-card img { width: 42px; height: 42px; object-fit: cover; border: 2px solid var(--manga-ink); background: #080a10; flex-shrink: 0; }
    .online-slot-placeholder {
      width: 42px; height: 42px; border: 2px dashed #475569; background: #090e1c;
      display: flex; align-items: center; justify-content: center;
      font-family: var(--dbz-display); font-size: 13px; color: #64748b; flex-shrink: 0;
    }
    .online-slot-info { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    .online-slot-role { font-size: 8.5px; font-weight: 800; color: #94a3b8; letter-spacing: 0.1em; }
    .online-slot-name { font-family: var(--dbz-display); font-size: 11.5px; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .online-slot-state { font-size: 8.5px; font-weight: 800; color: #fde047; letter-spacing: 0.08em; }
    .online-slot-state.ready { color: #4ade80; }

    .online-local-warning {
      display: none; padding: 6px 9px; background: rgba(127, 29, 29, 0.88);
      border: 2px solid #ef4444; font-size: 9.5px; font-weight: 800; color: #fecaca; letter-spacing: 0.06em;
    }
    .online-local-warning.show { display: block; }

    .online-relay-drawer {
      margin-top: auto; padding-top: 6px; border-top: 2px solid rgba(255,255,255,0.08);
      display: flex; flex-direction: column; gap: 6px;
    }
    .online-relay-body { display: flex; gap: 6px; align-items: center; }
    .online-relay-body.collapsed { display: none; }

    /* === STEP 3: 12-CHAPTER MANGA DAG TIMELINE & 7-BALL SHENRON SHRINE === */
    .manga-stage-bar {
      pointer-events: auto; display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
      padding: 10px 16px; background: var(--manga-bg);
      border-bottom: 4px solid var(--manga-ink); box-shadow: 0 6px 24px rgba(0,0,0,0.65); flex-shrink: 0;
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
    .manga-dag-scroll, .manga-stage-panel, .manga-hub-rail, .manga-bottom-dock, .online-panel, .online-rooms-list {
      scrollbar-width: thin; scrollbar-color: #f97316 #080a10;
    }
    .manga-dag-scroll::-webkit-scrollbar, .manga-stage-panel::-webkit-scrollbar, .manga-hub-rail::-webkit-scrollbar,
    .manga-bottom-dock::-webkit-scrollbar, .online-panel::-webkit-scrollbar, .online-rooms-list::-webkit-scrollbar { width: 7px; height: 7px; }
    .manga-dag-scroll::-webkit-scrollbar-track, .manga-stage-panel::-webkit-scrollbar-track, .manga-hub-rail::-webkit-scrollbar-track,
    .manga-bottom-dock::-webkit-scrollbar-track, .online-panel::-webkit-scrollbar-track, .online-rooms-list::-webkit-scrollbar-track { background: #080a10; border: 1px solid #1e293b; }
    .manga-dag-scroll::-webkit-scrollbar-thumb, .manga-stage-panel::-webkit-scrollbar-thumb, .manga-hub-rail::-webkit-scrollbar-thumb,
    .manga-bottom-dock::-webkit-scrollbar-thumb, .online-panel::-webkit-scrollbar-thumb, .online-rooms-list::-webkit-scrollbar-thumb { background: linear-gradient(90deg, #f97316, #fde047); border: 1.5px solid #080a10; }

    .manga-dag-grid {
      position: relative; display: grid; grid-template-columns: repeat(8, 172px); grid-auto-rows: 92px;
      gap: 14px 18px; min-width: max-content;
    }
    .manga-dag-svg { position: absolute; inset: 0; z-index: 0; pointer-events: none; overflow: visible; }
    .manga-node {
      position: relative; z-index: 2; cursor: pointer; padding: 7px 9px; text-align: left;
      background: #10172b; border: 3px solid var(--manga-ink); border-left: 6px solid var(--manga-cyan);
      box-shadow: 4px 4px 0 var(--manga-ink); color: #f8fafc; display: flex; flex-direction: column; justify-content: space-between;
      transition: transform 0.14s var(--manga-spring), border-color 0.14s ease;
    }
    .manga-node:hover { transform: translateY(-2px); border-color: var(--manga-cyan); }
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

    @media (max-width: 920px) {
      .manga-online-layout { grid-template-columns: 1fr; margin: 8px 10px 10px; }
    }
    @media (max-width: 760px) {
      .manga-hub-rail { width: 100vw; max-width: 100vw; min-width: 0; clip-path: none; padding: 12px 12px; }
      .manga-hub-rail::before, .manga-hub-rail::after { display: none; }
      .manga-faceoff-top { flex-direction: column; padding: 8px 10px 0; gap: 6px; }
      .manga-cutin { width: 100%; max-width: 100%; transform: none; }
      .manga-cutin-inner { transform: none; }
      .manga-roster-strip { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; }
      .manga-char-card { font-size: 8.5px; padding: 3px; }
      .manga-char-card img { height: 48px; }
      .manga-zone-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .manga-zone-card { height: 54px; }
      .shenron-wish-grid { grid-template-columns: 1fr; }
      .manga-bottom-dock { margin: 0 6px 8px; max-height: 60vh; }
      .online-matchup-grid { grid-template-columns: 1fr; }
      .online-code-hero { font-size: 20px; }
    }
  `;
  document.head.appendChild(style);
}
