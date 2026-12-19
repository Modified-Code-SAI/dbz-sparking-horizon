/**
 * Sparking! ZERO Corner HUD & Bold Manga-Panel Stylesheet (v18.0).
 * Enforces:
 *  - <= 15% HUD screen coverage, <= 28 HUD words, 0 emojis, 0 overlaps
 *  - Illustrated bottom-right Action Dock with bespoke anime SVGs, non-overlapping top keycaps,
 *    underneath labels, Ki/Stock cost dots, cooldown curtain & crisp dimmed-vs-ready contrast
 *  - Click-through `#dbz-clash-banner` (pointer-events: none; buttons pointer-events: auto)
 *  - Pre-Match Cinema widescreen letterbox + angled VS nameplate slash + SKIP pill
 *  - Tenkaichi 5-layer HP bars, Curved Sparking! Ki Arc, Radial Wheel & 390x844 Mobile Layout
 */

import { injectMangaMenuStyles } from './mangaStyles.mjs';

export function injectDBZStudioStyles() {
  if (typeof document === 'undefined') return;
  if (!document.getElementById('dbz-aaa-fonts')) {
    const link = document.createElement('link');
    link.id = 'dbz-aaa-fonts';
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=Chakra+Petch:ital,wght@0,600;0,700;1,700&family=Russo+One&display=swap';
    document.head.appendChild(link);
  }
  injectMangaMenuStyles();
  if (document.getElementById('dbz-aaa-hud-styles')) return;

  const style = document.createElement('style');
  style.id = 'dbz-aaa-hud-styles';
  style.textContent = `
    :root {
      --dbz-display: 'Russo One', 'Chakra Petch', sans-serif;
      --dbz-ui: 'Chakra Petch', sans-serif;
      --dbz-gold: #f59e0b;
      --dbz-gold-hi: #fde047;
      --dbz-orange: #f97316;
      --dbz-cyan: #38bdf8;
      --dbz-ink: #080a10;
      --dbz-hp-l0: linear-gradient(90deg,#b91c1c 0%,#ef4444 75%,#fca5a5 100%);
      --dbz-hp-l1: linear-gradient(90deg,#c2410c 0%,#f97316 75%,#fed7aa 100%);
      --dbz-hp-l2: linear-gradient(90deg,#ca8a04 0%,#facc15 75%,#fef08a 100%);
      --dbz-hp-l3: linear-gradient(90deg,#15803d 0%,#4ade80 75%,#dcfce7 100%);
      --dbz-hp-l4: linear-gradient(90deg,#0284c7 0%,#38bdf8 75%,#e0f2fe 100%);
      --dbz-tele-gold: #fde047;
      --dbz-tele-red: #ef4444;
      --dbz-tele-cyan: #38bdf8;
      --dbz-boss-stagger: linear-gradient(90deg,#f59e0b 0%,#fde047 75%,#ffffff 100%);
      --dbz-plate: polygon(12px 0%, 100% 0%, calc(100% - 12px) 100%, 0% 100%);
      --dbz-plate-sm: polygon(7px 0%, 100% 0%, calc(100% - 7px) 100%, 0% 100%);
    }
    body.cb-protanopia {
      --dbz-hp-l0: linear-gradient(90deg,#92400e 0%,#d97706 75%,#fde68a 100%);
      --dbz-hp-l1: linear-gradient(90deg,#b45309 0%,#f59e0b 75%,#fef3c7 100%);
      --dbz-hp-l3: linear-gradient(90deg,#0369a1 0%,#38bdf8 75%,#e0f2fe 100%);
      --dbz-hp-l4: linear-gradient(90deg,#1d4ed8 0%,#60a5fa 75%,#dbeafe 100%);
      --dbz-tele-gold: #38bdf8;
      --dbz-tele-red: #facc15;
      --dbz-tele-cyan: #ffffff;
    }
    body.cb-deuteranopia {
      --dbz-hp-l0: linear-gradient(90deg,#9a3412 0%,#ea580c 75%,#fed7aa 100%);
      --dbz-hp-l3: linear-gradient(90deg,#0284c7 0%,#38bdf8 75%,#e0f2fe 100%);
      --dbz-tele-gold: #38bdf8;
      --dbz-tele-red: #f97316;
      --dbz-tele-cyan: #fde047;
    }
    body.cb-tritanopia {
      --dbz-hp-l0: linear-gradient(90deg,#9f1239 0%,#fb7185 75%,#ffe4e6 100%);
      --dbz-hp-l3: linear-gradient(90deg,#0f766e 0%,#2dd4bf 75%,#ccfbf1 100%);
      --dbz-tele-gold: #2dd4bf;
      --dbz-tele-red: #f43f5e;
      --dbz-tele-cyan: #fef08a;
    }
    body.dbz-reduced-flash *, body.dbz-reduced-flash *::before, body.dbz-reduced-flash *::after {
      animation-duration: 0.01ms !important;
      animation-iteration-count: 1 !important;
    }

    @keyframes dbzSparkPulse {
      0%, 100% { filter: drop-shadow(0 0 6px rgba(253,224,71,0.85)); }
      50% { filter: drop-shadow(0 0 14px rgba(249,115,22,1)); }
    }
    @keyframes dbzCinemaSlashIn {
      0% { opacity: 0; transform: translateX(-50%) skewX(-12deg) scale(1.12); }
      100% { opacity: 1; transform: translateX(-50%) skewX(-12deg) scale(1); }
    }

    .dbz-root { position:fixed; inset:0; pointer-events:none; z-index:20; font-family:var(--dbz-ui); color:#f8fafc; user-select:none; }
    .dbz-top-hud { position:fixed; inset:0; pointer-events:none; }
    .dbz-side-stack { position:fixed; top:12px; left:16px; display:flex; flex-direction:column; gap:5px; width:306px; max-width:36vw; }
    .dbz-side-stack.right { left:auto; right:16px; align-items:flex-end; }
    .dbz-center-top { position:fixed; top:10px; left:50%; transform:translateX(-50%); display:flex; flex-direction:column; align-items:center; gap:4px; }

    /* === SPARKING! ZERO CORNER FIGHTER CARD === */
    .dbz-fighter-card {
      position:relative; display:flex; align-items:center; gap:8px; padding:6px 10px 6px 8px; width:100%;
      background:linear-gradient(135deg, rgba(9,13,24,0.94), rgba(15,23,42,0.86));
      border:2.5px solid var(--dbz-ink); border-left:5px solid var(--dbz-orange);
      clip-path:var(--dbz-plate); box-shadow:4px 4px 0 rgba(8,10,16,0.9);
    }
    .dbz-fighter-card.right {
      flex-direction:row-reverse; text-align:right; padding:6px 8px 6px 10px;
      border-left:2.5px solid var(--dbz-ink); border-right:5px solid var(--dbz-cyan);
    }
    .dbz-fighter-card.awakened { border-color:var(--dbz-gold-hi); box-shadow:0 0 18px rgba(253,224,71,0.5), 4px 4px 0 var(--dbz-ink); }
    .dbz-fighter-card.sparking { border-color:var(--dbz-orange); box-shadow:0 0 24px rgba(249,115,22,0.75), 4px 4px 0 var(--dbz-ink); }

    .dbz-portrait-frame {
      position:relative; width:46px; height:46px; flex-shrink:0;
      clip-path:polygon(10% 0%, 100% 0%, 90% 100%, 0% 100%);
      background:linear-gradient(135deg, #f97316, #fde047); padding:2px; border:2px solid var(--dbz-ink);
    }
    .dbz-fighter-card.right .dbz-portrait-frame { background:linear-gradient(135deg, #38bdf8, #818cf8); }
    .dbz-portrait { width:100%; height:100%; object-fit:cover; object-position:center 18%; display:block; background:#080a10; clip-path:polygon(10% 0%, 100% 0%, 90% 100%, 0% 100%); }

    .dbz-bars { flex:1; min-width:0; display:flex; flex-direction:column; gap:3px; }
    .dbz-name-row { display:flex; justify-content:space-between; align-items:center; gap:5px; }
    .dbz-fighter-card.right .dbz-name-row { flex-direction:row-reverse; }
    .dbz-fname { font-family:var(--dbz-display); font-size:12px; letter-spacing:0.06em; text-transform:uppercase; color:#fff; text-shadow:2px 2px 0 var(--dbz-ink); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .dbz-ssj-tag { display:none; padding:1px 5px; clip-path:var(--dbz-plate-sm); background:linear-gradient(90deg,#f97316,#fde047); color:#080a10; font-family:var(--dbz-display); font-size:8px; letter-spacing:0.07em; flex-shrink:0; border:1px solid var(--dbz-ink); }
    .dbz-spark-tag { display:none; padding:1px 5px; clip-path:var(--dbz-plate-sm); background:linear-gradient(90deg,#fde047,#f97316); color:#080a10; font-family:var(--dbz-display); font-size:8px; letter-spacing:0.08em; flex-shrink:0; animation:dbzSparkPulse 0.9s infinite; }

    /* Tenkaichi 5-Layer Color-Stacked HP Track */
    .dbz-hp-track { position:relative; height:12px; background:#090d18; transform:skewX(-12deg); overflow:hidden; border:2px solid var(--dbz-ink); box-shadow:inset 0 0 4px rgba(0,0,0,0.85); }
    .dbz-hp-under { position:absolute; inset:0; width:100%; background:transparent; }
    .dbz-hp-trail { position:absolute; inset:0; width:100%; background:#fefce8; transition:width 0.42s cubic-bezier(0.22,1,0.36,1); }
    .dbz-hp-fill { position:absolute; inset:0; width:100%; background:var(--dbz-hp-l4); transition:width 0.06s linear; }
    .dbz-hp-meta { display:flex; align-items:center; justify-content:space-between; gap:6px; }
    .dbz-fighter-card.right .dbz-hp-meta { flex-direction:row-reverse; }
    .dbz-hp-pips { display:flex; gap:3px; align-items:center; }
    .dbz-hp-pip { width:11px; height:4px; transform:skewX(-12deg); background:rgba(255,255,255,0.14); border:1px solid var(--dbz-ink); }
    .dbz-hp-pip.l0 { background:#ef4444; }
    .dbz-hp-pip.l1 { background:#f97316; }
    .dbz-hp-pip.l2 { background:#facc15; }
    .dbz-hp-pip.l3 { background:#4ade80; }
    .dbz-hp-pip.l4 { background:#38bdf8; }

    /* Glowing 0-5 Skill Count Stocks */
    .dbz-stocks { display:flex; gap:3px; align-items:center; }
    .dbz-stock-pip { width:8px; height:8px; transform:rotate(45deg); background:rgba(255,255,255,0.12); border:1.5px solid var(--dbz-ink); box-shadow:0 0 0 1px rgba(251,191,36,0.4); transition:all 0.16s ease; }
    .dbz-stock-pip.on { background:var(--dbz-gold-hi); box-shadow:0 0 8px var(--dbz-orange); }
    .dbz-stock-pip.cyan { background:var(--dbz-cyan); box-shadow:0 0 8px var(--dbz-cyan); }

    /* Curved Sparking! Overdrive Ki Arc */
    .dbz-ki-arc-wrap { position:relative; width:46px; height:46px; flex-shrink:0; display:flex; align-items:center; justify-content:center; }
    .dbz-ki-arc-svg { width:46px; height:46px; overflow:visible; }
    .dbz-ki-arc-bg { fill:none; stroke:rgba(15,23,42,0.95); stroke-width:6.5; stroke-linecap:round; }
    .dbz-ki-arc-fill { fill:none; stroke:#38bdf8; stroke-width:5; stroke-linecap:round; transition:stroke-dashoffset 0.06s linear, stroke 0.14s ease; }
    .dbz-ki-arc-wrap.maxed .dbz-ki-arc-fill { stroke:#fde047; filter:drop-shadow(0 0 6px #fde047); }
    .dbz-ki-arc-wrap.sparking .dbz-ki-arc-fill { stroke:#f97316; animation:dbzSparkPulse 0.7s infinite; }
    .dbz-ki-arc-num { position:absolute; font-family:var(--dbz-display); font-size:10px; color:#e0f2fe; text-shadow:1px 1px 0 var(--dbz-ink); }
    .dbz-ki-arc-wrap.sparking .dbz-ki-arc-num { color:#fde047; }

    /* 2P Co-Op Ally Mini HP Card */
    .dbz-ally-card {
      display:none; align-items:center; gap:7px; padding:4px 9px; width:212px;
      background:rgba(9,13,24,0.92); border:2px solid var(--dbz-ink); border-left:4px solid #22c55e;
      clip-path:var(--dbz-plate-sm); box-shadow:3px 3px 0 var(--dbz-ink);
    }
    .dbz-ally-card img { width:26px; height:26px; object-fit:cover; object-position:center 18%; border:1.5px solid var(--dbz-ink); }
    .dbz-ally-bars { flex:1; min-width:0; display:flex; flex-direction:column; gap:2px; }
    .dbz-ally-name { font-family:var(--dbz-display); font-size:9px; color:#86efac; letter-spacing:0.08em; }
    .dbz-ally-hp { height:6px; background:#090d18; border:1px solid var(--dbz-ink); overflow:hidden; }
    .dbz-ally-hp > div { height:100%; width:100%; background:linear-gradient(90deg,#16a34a,#4ade80); }

    /* Team Battle Bench Reserve Portraits */
    .dbz-bench-row { display:none; gap:5px; padding-left:6px; pointer-events:auto; }
    .dbz-side-stack.right .dbz-bench-row { padding-left:0; padding-right:6px; justify-content:flex-end; }
    .dbz-bench-pill { display:flex; align-items:center; gap:5px; padding:3px 7px; clip-path:var(--dbz-plate-sm); background:rgba(9,13,24,0.9); border:2px solid var(--dbz-ink); cursor:pointer; }
    .dbz-bench-pill.ko { opacity:0.38; filter:grayscale(1); cursor:default; }
    .dbz-bench-pill img { width:22px; height:22px; object-fit:cover; object-position:center 18%; }
    .dbz-bench-hp { width:34px; height:4px; background:#090d18; overflow:hidden; }
    .dbz-bench-hp > div { height:100%; background:#4ade80; }
    .dbz-bench-key { font-size:9px; font-weight:800; color:var(--dbz-gold-hi); }

    /* Top-Center Timer, Lock-On Pill, Net Pill & Raid Boss Bar */
    .dbz-timer-box {
      font-family:var(--dbz-display); font-size:26px; line-height:1; letter-spacing:0.06em; color:#fff;
      text-shadow:2px 2px 0 var(--dbz-ink), 0 0 12px rgba(56,189,248,0.45);
      padding:3px 14px; background:rgba(9,13,24,0.92); clip-path:var(--dbz-plate-sm);
      border:2.5px solid var(--dbz-ink); border-bottom:3px solid var(--dbz-orange); font-variant-numeric:tabular-nums;
    }
    .dbz-timer-box.urgent { color:#fda4af; border-bottom-color:#ef4444; }
    .dbz-fly-pill {
      padding:2px 10px; clip-path:var(--dbz-plate-sm); background:rgba(9,13,24,0.9);
      border:2px solid var(--dbz-ink); border-bottom:2px solid var(--dbz-gold);
      font-family:var(--dbz-display); font-size:9px; letter-spacing:0.09em; color:var(--dbz-gold-hi);
      pointer-events:auto; cursor:pointer; text-transform:uppercase;
    }
    .dbz-fly-pill.free { border-bottom-color:var(--dbz-cyan); color:#7dd3fc; }
    .dbz-net-pill {
      display:none; padding:2px 9px; clip-path:var(--dbz-plate-sm); background:rgba(9,13,24,0.92);
      border:2px solid var(--dbz-ink); border-left:3px solid var(--dbz-cyan);
      font-family:var(--dbz-display); font-size:9px; letter-spacing:0.08em; color:#7dd3fc; font-variant-numeric:tabular-nums;
    }
    .dbz-fps-badge { padding:2px 8px; clip-path:var(--dbz-plate-sm); background:rgba(9,13,24,0.88); border:1.5px solid var(--dbz-ink); font-size:9px; font-weight:800; color:#7dd3fc; display:none; pointer-events:auto; cursor:pointer; }

    .dbz-dball-row { display:none; align-items:center; gap:5px; padding-left:6px; }
    .dbz-side-stack.right .dbz-dball-row { padding-left:0; padding-right:6px; justify-content:flex-end; }
    .dbz-dball-pip { width:11px; height:11px; border-radius:50%; background:rgba(9,13,24,0.9); border:1.5px solid var(--dbz-ink); }
    .dbz-dball-pip.on { background:radial-gradient(circle at 35% 30%, #fef08a 0%, #f97316 68%, #c2410c 100%); box-shadow:0 0 8px rgba(249,115,22,0.9); }
    .dbz-dball-surge { display:none; padding:1px 6px; clip-path:var(--dbz-plate-sm); background:linear-gradient(90deg,#f97316,#fde047); color:#080a10; font-family:var(--dbz-display); font-size:8px; }
    .dbz-dball-row.surge .dbz-dball-surge { display:inline-block; }

    .dbz-boss-bar {
      display:none; flex-direction:column; gap:3px; width:236px; padding:4px 10px;
      background:rgba(9,13,24,0.94); border:2px solid var(--dbz-ink); border-left:4px solid var(--dbz-tele-red); border-right:4px solid var(--dbz-gold);
      clip-path:var(--dbz-plate-sm); box-shadow:3px 3px 0 var(--dbz-ink);
    }
    .dbz-boss-bar.broken { border-left-color:var(--dbz-cyan); box-shadow:0 0 16px rgba(56,189,248,0.5); }
    .dbz-boss-head { display:flex; justify-content:space-between; align-items:center; gap:6px; font-family:var(--dbz-display); font-size:9px; letter-spacing:0.06em; color:#fde047; }
    #dbz-boss-name { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0; }
    .dbz-boss-phase { color:#7dd3fc; flex-shrink:0; }
    .dbz-boss-stagger-track { width:100%; height:5px; background:#090d18; transform:skewX(-12deg); overflow:hidden; border:1px solid var(--dbz-ink); }
    .dbz-boss-stagger-fill { height:100%; width:100%; background:var(--dbz-boss-stagger); transition:width 0.08s linear; }
    .dbz-boss-bar.broken .dbz-boss-stagger-fill { background:linear-gradient(90deg,#38bdf8,#ffffff); }

    /* Non-Blocking Rival Banter, Net Banner, 60s Drill Ribbon, Combo, Subtitles, Toast */
    .dbz-banter-pill {
      position:fixed; bottom:18px; left:18px; z-index:26; display:none; align-items:center; gap:8px; max-width:270px;
      padding:5px 11px 5px 7px; clip-path:var(--dbz-plate-sm); background:rgba(9,13,24,0.94);
      border:2px solid var(--dbz-ink); border-left:4px solid var(--dbz-cyan); box-shadow:4px 4px 0 var(--dbz-ink); pointer-events:none;
    }
    .dbz-banter-avatar { width:28px; height:28px; flex-shrink:0; object-fit:cover; object-position:center 18%; border:1.5px solid var(--dbz-ink); }
    .dbz-banter-body { display:flex; flex-direction:column; gap:1px; min-width:0; }
    .dbz-banter-speaker { font-family:var(--dbz-display); font-size:9px; letter-spacing:0.1em; color:var(--dbz-gold-hi); text-transform:uppercase; }
    .dbz-banter-lines { display:flex; flex-wrap:wrap; gap:3px; font-size:10px; font-weight:700; color:#e2e8f0; line-height:1.2; }

    .dbz-net-banner {
      display:none; padding:4px 14px; clip-path:var(--dbz-plate-sm); background:rgba(9,13,24,0.94);
      border:2px solid var(--dbz-ink); border-left:4px solid var(--dbz-gold-hi); border-right:4px solid var(--dbz-cyan);
      font-family:var(--dbz-display); font-size:10px; letter-spacing:0.1em; color:#fde047;
      pointer-events:none; text-transform:uppercase; white-space:nowrap; box-shadow:3px 3px 0 var(--dbz-ink);
    }

    .dbz-onboarding-ribbon {
      position:fixed; bottom:78px; left:50%; transform:translateX(-50%); z-index:28;
      display:none; align-items:center; gap:8px; padding:5px 12px;
      background:rgba(9,13,24,0.94); border:2.5px solid var(--dbz-ink); border-left:5px solid var(--dbz-orange);
      clip-path:var(--dbz-plate-sm); box-shadow:4px 4px 0 var(--dbz-ink); pointer-events:auto;
    }
    .dbz-onboarding-ribbon.flash { border-left-color:#22c55e; box-shadow:0 0 18px rgba(34,197,94,0.55), 4px 4px 0 var(--dbz-ink); }
    .dbz-onb-dots { display:flex; gap:4px; align-items:center; }
    .dbz-onb-dot { width:7px; height:7px; transform:rotate(45deg); background:rgba(255,255,255,0.22); border:1px solid var(--dbz-ink); display:inline-block; }
    .dbz-onb-dot.done { background:#22c55e; }
    .dbz-onb-dot.cur { background:var(--dbz-gold-hi); box-shadow:0 0 6px var(--dbz-orange); }
    .dbz-onb-step { font-size:9px; font-weight:800; color:#7dd3fc; }
    .dbz-onb-action { font-family:var(--dbz-display); font-size:11px; letter-spacing:0.08em; color:#fff; }
    .dbz-onb-key { font-family:var(--dbz-display); font-size:10px; color:var(--dbz-gold-hi); }
    .dbz-onb-time { font-size:9px; font-weight:700; color:#94a3b8; font-variant-numeric:tabular-nums; }
    .dbz-onb-skip { padding:2px 7px; border:1.5px solid var(--dbz-ink); clip-path:var(--dbz-plate-sm); background:#162038; color:#e2e8f0; font-family:var(--dbz-ui); font-size:9px; font-weight:800; cursor:pointer; }

    .dbz-combo-box { position:fixed; left:22px; top:128px; display:none; flex-direction:column; align-items:flex-start; transform:skewX(-10deg); pointer-events:none; transition:transform 0.08s ease-out; }
    .dbz-combo-box.pop { transform:skewX(-10deg) scale(1.12); }
    .dbz-combo-hits { font-family:var(--dbz-display); font-size:34px; line-height:0.92; color:var(--dbz-gold-hi); text-shadow:3px 3px 0 var(--dbz-ink), 0 0 16px rgba(249,115,22,0.7); }
    .dbz-combo-dmg { font-size:11px; font-weight:800; letter-spacing:0.12em; color:#e0f2fe; background:rgba(9,13,24,0.92); padding:2px 10px; border:2px solid var(--dbz-ink); border-left:4px solid var(--dbz-cyan); }

    .dbz-trial-bar { position:fixed; top:86px; left:50%; transform:translateX(-50%); display:none; align-items:center; gap:10px; padding:6px 16px; clip-path:var(--dbz-plate); background:rgba(9,13,24,0.94); border:2px solid var(--dbz-ink); border-left:4px solid var(--dbz-cyan); font-size:11px; font-weight:700; pointer-events:auto; }
    .dbz-input-tape { position:fixed; left:18px; bottom:84px; display:none; flex-direction:column; gap:3px; pointer-events:none; }
    .dbz-input-chip { padding:2px 8px; background:rgba(9,13,24,0.9); border:1.5px solid var(--dbz-ink); border-left:3px solid var(--dbz-gold); font-size:10px; font-weight:800; color:#fde047; }
    .dbz-subtitle-bar { position:fixed; bottom:80px; left:50%; transform:translateX(-50%); max-width:560px; padding:4px 14px; background:rgba(9,13,24,0.92); border:2px solid var(--dbz-ink); border-left:4px solid var(--dbz-gold); font-size:12px; font-weight:700; color:#f1f5f9; text-align:center; display:none; pointer-events:none; }
    .dbz-toast { position:fixed; top:86px; right:20px; z-index:60; display:none; align-items:center; gap:10px; padding:9px 16px; clip-path:var(--dbz-plate); background:rgba(9,13,24,0.96); border:2.5px solid var(--dbz-ink); border-left:5px solid var(--dbz-gold-hi); box-shadow:5px 5px 0 var(--dbz-ink); }

    /* Hold-to-Peek Technique & Transform Radial Wheel */
    .dbz-radial-wheel {
      position:fixed; bottom:82px; right:22px; width:176px; height:176px; z-index:34;
      display:none; align-items:center; justify-content:center; pointer-events:none;
    }
    .dbz-radial-wheel.show { display:flex; }
    .dbz-radial-core {
      width:52px; height:52px; border-radius:50%; background:rgba(9,13,24,0.96);
      border:3px solid var(--dbz-ink); box-shadow:0 0 14px rgba(249,115,22,0.55);
      display:flex; align-items:center; justify-content:center;
      font-family:var(--dbz-display); font-size:9px; color:var(--dbz-gold-hi);
    }
    .dbz-radial-node {
      position:absolute; padding:4px 8px; background:rgba(9,13,24,0.95);
      border:2px solid var(--dbz-ink); border-left:3px solid var(--dbz-orange);
      clip-path:var(--dbz-plate-sm); font-family:var(--dbz-display); font-size:9px; color:#fff; white-space:nowrap;
    }
    .dbz-radial-node.n-top { top:4px; left:50%; transform:translateX(-50%); border-left-color:var(--dbz-gold-hi); }
    .dbz-radial-node.n-right { right:0; top:50%; transform:translateY(-50%); border-left-color:var(--dbz-cyan); }
    .dbz-radial-node.n-bottom { bottom:4px; left:50%; transform:translateX(-50%); border-left-color:#ef4444; }
    .dbz-radial-node.n-left { left:0; top:50%; transform:translateY(-50%); border-left-color:#22c55e; }

    /* === v18.0 ILLUSTRATED BOTTOM-RIGHT MANGA ACTION DOCK === */
    .dbz-skill-dock {
      position:fixed; bottom:14px; right:16px; display:flex; gap:5px; align-items:flex-end;
    }
    .dbz-device-pill {
      display:flex; align-items:center; justify-content:center; width:24px; height:54px;
      background:rgba(9,13,24,0.92); border:2px solid var(--dbz-ink); clip-path:var(--dbz-plate-sm);
      color:#7dd3fc; box-shadow:3px 3px 0 rgba(8,10,16,0.88);
    }
    .dbz-device-pill.pad { border-bottom:2.5px solid var(--dbz-gold); color:var(--dbz-gold-hi); }

    .dbz-skill-slot {
      position:relative; width:56px; height:54px; overflow:hidden;
      display:flex; flex-direction:column; align-items:center; justify-content:space-between;
      padding:15px 3px 3px;
      background:linear-gradient(165deg, rgba(16,24,44,0.95) 0%, rgba(9,13,24,0.96) 100%);
      border:2.5px solid #1e293b; clip-path:polygon(6px 0%, 100% 0%, calc(100% - 6px) 100%, 0% 100%);
      box-shadow:3px 3px 0 rgba(8,10,16,0.92);
      color:#94a3b8; opacity:0.48; filter:saturate(0.32);
      transition:opacity 0.14s ease, filter 0.14s ease, border-color 0.14s ease, transform 0.12s ease, box-shadow 0.14s ease;
    }
    .dbz-skill-slot.wide { width:60px; }
    .dbz-skill-slot.ready {
      opacity:1; filter:none; border-color:var(--dbz-gold); color:var(--dbz-gold-hi);
      background:linear-gradient(165deg, rgba(44,26,12,0.95) 0%, rgba(12,17,32,0.96) 100%);
      box-shadow:0 0 12px rgba(249,115,22,0.46), 3px 3px 0 var(--dbz-ink);
    }
    .dbz-skill-slot.cyan.ready {
      border-color:var(--dbz-cyan); color:#7dd3fc;
      background:linear-gradient(165deg, rgba(10,36,60,0.95) 0%, rgba(11,17,32,0.96) 100%);
      box-shadow:0 0 12px rgba(56,189,248,0.48), 3px 3px 0 var(--dbz-ink);
    }
    .dbz-skill-slot.active-flare {
      border-color:#fef08a; color:#fffbeb;
      box-shadow:0 0 18px rgba(253,224,71,0.82), 3px 3px 0 var(--dbz-ink);
    }
    .dbz-skill-slot.maxed {
      opacity:0.74; filter:saturate(0.8); border-color:#22c55e; color:#86efac;
    }
    .dbz-skill-slot.peek-btn {
      width:38px; opacity:0.92; filter:none; pointer-events:auto; cursor:pointer;
      border-color:#334155; color:#cbd5e1; padding:15px 2px 5px;
    }
    .dbz-skill-slot.peek-btn:hover { border-color:var(--dbz-cyan); color:#fff; }

    /* Non-overlapping top keycap pill bar */
    .dbz-skill-key {
      position:absolute; top:0; left:0; right:0; height:13px; z-index:4;
      display:flex; align-items:center; justify-content:center;
      background:rgba(6,9,18,0.94); border-bottom:1.5px solid var(--dbz-ink);
      font-family:var(--dbz-display); font-size:7.5px; letter-spacing:0.06em; color:var(--dbz-gold-hi);
      text-transform:uppercase; line-height:1;
    }
    .dbz-skill-slot.cyan .dbz-skill-key { color:#7dd3fc; }
    .dbz-skill-icon {
      position:relative; z-index:3; width:21px; height:21px;
      display:flex; align-items:center; justify-content:center;
    }
    .dbz-skill-icon svg { width:21px; height:21px; display:block; }
    .dbz-skill-lbl {
      position:relative; z-index:3; font-family:var(--dbz-display); font-size:7.2px;
      letter-spacing:0.03em; line-height:1; text-transform:uppercase; color:#f8fafc;
      text-shadow:1px 1px 0 #080a10; white-space:nowrap;
    }
    .dbz-skill-costs {
      position:absolute; top:16px; right:4px; z-index:4;
      display:flex; flex-direction:column; gap:2px; align-items:center;
    }
    .dbz-cost-dot {
      width:4px; height:4px; border-radius:50%; background:rgba(148,163,184,0.34);
      border:1px solid #080a10;
    }
    .dbz-cost-dot.stock { border-radius:0; transform:rotate(45deg); width:4.5px; height:4.5px; }
    .dbz-skill-slot.ready .dbz-cost-dot.ki { background:#38bdf8; box-shadow:0 0 4px #38bdf8; }
    .dbz-skill-slot.ready .dbz-cost-dot.stock { background:#fde047; box-shadow:0 0 5px #f97316; }

    /* Cooldown fill curtain */
    .dbz-skill-cd {
      position:absolute; left:0; right:0; bottom:0; height:0%; z-index:2; pointer-events:none;
      background:linear-gradient(180deg, rgba(249,115,22,0.35), rgba(6,9,18,0.86));
      border-top:1px solid rgba(253,224,71,0.65); transition:height 0.08s linear;
    }

    /* === PRE-MATCH ANIME CINEMA OVERLAY (v18.0) === */
    .dbz-cinema-overlay {
      position:fixed; inset:0; z-index:38; display:none; pointer-events:none;
    }
    .dbz-cinema-overlay.active { display:block; }
    .dbz-cinema-bar {
      position:fixed; left:0; right:0; height:10.5vh; min-height:54px; max-height:92px;
      background:#05070e; z-index:39; pointer-events:none;
    }
    .dbz-cinema-bar.top { top:0; border-bottom:3px solid var(--dbz-orange); }
    .dbz-cinema-bar.bottom { bottom:0; border-top:3px solid var(--dbz-cyan); }
    .dbz-cinema-slash {
      position:fixed; left:50%; bottom:12.5vh; transform:translateX(-50%) skewX(-12deg); z-index:40;
      padding:8px 26px; background:rgba(9,13,24,0.95);
      border:3px solid var(--dbz-ink); border-left:7px solid var(--dbz-orange); border-right:7px solid var(--dbz-cyan);
      box-shadow:7px 7px 0 var(--dbz-ink), 0 0 28px rgba(249,115,22,0.45);
      display:flex; flex-direction:column; align-items:center; gap:2px;
      animation:dbzCinemaSlashIn 0.24s cubic-bezier(0.22,1.3,0.36,1) both;
    }
    .dbz-cinema-slash-inner { transform:skewX(12deg); text-align:center; }
    .dbz-cinema-zone { font-size:9.5px; font-weight:800; letter-spacing:0.22em; color:#7dd3fc; text-transform:uppercase; }
    .dbz-cinema-matchup {
      display:flex; align-items:center; justify-content:center; gap:14px;
      font-family:var(--dbz-display); font-size:clamp(18px, 3vw, 28px); letter-spacing:0.06em; color:#fff;
      text-shadow:3px 3px 0 var(--dbz-ink); text-transform:uppercase; white-space:nowrap;
    }
    .dbz-cinema-vs {
      padding:1px 9px; background:linear-gradient(120deg,#f97316,#fde047); color:#080a10;
      border:2px solid var(--dbz-ink); font-size:0.78em; text-shadow:none;
    }
    .dbz-cinema-skip {
      position:fixed; right:22px; bottom:20px; z-index:41; pointer-events:auto; cursor:pointer;
      padding:6px 14px; background:rgba(15,23,42,0.94); border:2px solid var(--dbz-gold);
      clip-path:var(--dbz-plate-sm); color:var(--dbz-gold-hi);
      font-family:var(--dbz-display); font-size:10px; letter-spacing:0.12em; text-transform:uppercase;
    }
    .dbz-cinema-skip:hover { background:#f97316; color:#080a10; }

    .dbz-context-prompt { position:fixed; bottom:84px; left:50%; transform:translateX(-50%); padding:5px 16px; clip-path:var(--dbz-plate); background:rgba(9,13,24,0.94); border:2px solid var(--dbz-ink); border-bottom:3px solid var(--dbz-orange); font-family:var(--dbz-display); font-size:12px; letter-spacing:0.11em; color:#fff; opacity:0; transition:opacity 0.2s ease; pointer-events:none; text-transform:uppercase; }
    .dbz-context-prompt.show { opacity:1; }
    .dbz-callout { position:fixed; top:16%; left:50%; transform:translateX(-50%) skewX(-10deg); width:90vw; max-width:720px; text-align:center; font-family:var(--dbz-display); font-size:32px; letter-spacing:0.1em; color:var(--dbz-gold-hi); text-shadow:3px 3px 0 var(--dbz-ink), 0 0 22px rgba(249,115,22,0.8); opacity:0; transition:opacity 0.16s ease; text-transform:uppercase; pointer-events:none; }
    .dbz-callout.dramatic { font-size:38px; color:#fff; background:linear-gradient(90deg, transparent, rgba(9,13,24,0.92) 20%, rgba(9,13,24,0.92) 80%, transparent); padding:6px 18px; border-top:3px solid var(--dbz-gold-hi); border-bottom:3px solid var(--dbz-orange); }

    .dbz-reticle { position:fixed; left:0; top:0; width:46px; height:46px; margin:-23px 0 0 -23px; pointer-events:none; display:none; color:rgba(253,224,71,0.9); filter:drop-shadow(0 0 6px rgba(245,158,11,0.75)); }
    .dbz-reticle.tele-gold { color:var(--dbz-tele-gold); filter:drop-shadow(0 0 10px var(--dbz-tele-gold)); }
    .dbz-reticle.tele-red { color:var(--dbz-tele-red); filter:drop-shadow(0 0 12px var(--dbz-tele-red)); }
    .dbz-reticle.tele-cyan { color:var(--dbz-tele-cyan); filter:drop-shadow(0 0 12px var(--dbz-tele-cyan)); }
    .dbz-scouter-dist { position:absolute; left:50%; top:46px; transform:translateX(-50%); padding:0 5px; background:rgba(9,13,24,0.88); border-bottom:1.5px solid currentColor; font-family:var(--dbz-display); font-size:9px; color:currentColor; white-space:nowrap; font-variant-numeric:tabular-nums; }
    .dbz-scouter-tele { position:absolute; inset:0; display:none; align-items:center; justify-content:center; }
    .dbz-reticle.tele-gold .dbz-scouter-tele.gold { display:flex; }
    .dbz-reticle.tele-red .dbz-scouter-tele.red { display:flex; }
    .dbz-reticle.tele-cyan .dbz-scouter-tele.cyan { display:flex; }
    .dbz-free-crosshair { position:fixed; left:50%; top:50%; width:28px; height:28px; margin:-14px 0 0 -14px; pointer-events:none; display:none; color:rgba(125,211,252,0.82); }

    /* Click-Through Clash Banner (only buttons capture pointer events -> canvas LMB smashing ALWAYS registers!) */
    .dbz-clash-banner { position:fixed; bottom:86px; left:50%; transform:translateX(-50%); width:420px; max-width:90vw; padding:12px 20px; background:rgba(9,13,24,0.95); border:3px solid var(--dbz-ink); border-top:3px solid var(--dbz-gold-hi); border-bottom:3px solid var(--dbz-cyan); clip-path:var(--dbz-plate); display:none; flex-direction:column; align-items:center; gap:8px; pointer-events:none; z-index:35; }
    .dbz-clash-banner button { pointer-events:auto; }
    .dbz-clash-title { font-family:var(--dbz-display); font-size:19px; letter-spacing:0.12em; color:var(--dbz-gold-hi); text-transform:uppercase; }
    .dbz-clash-track { width:100%; height:15px; transform:skewX(-12deg); background:#9333ea; overflow:hidden; border:2px solid var(--dbz-ink); position:relative; }
    .dbz-clash-fill { height:100%; width:50%; background:linear-gradient(90deg,#0284c7,#38bdf8,#fff); transition:width 0.05s linear; }
    .dbz-clash-marker { position:absolute; top:-2px; bottom:-2px; width:5px; background:#fff; left:50%; transform:translateX(-50%); box-shadow:0 0 12px #fff; }

    /* Shared Legacy/Settings Blade, Badges, Inputs & KO Overlay */
    .dbz-blade-backdrop { position:fixed; inset:0; z-index:55; pointer-events:none; background:linear-gradient(90deg, rgba(6,9,18,0.82) 0%, rgba(6,9,18,0.45) 44%, rgba(6,9,18,0.12) 100%); display:flex; align-items:stretch; }
    .dbz-blade { pointer-events:auto; width:430px; max-width:94vw; padding:14px 28px 12px 18px; background-color:rgba(9,13,24,0.96); background-image:radial-gradient(rgba(255,255,255,0.065) 1.2px, transparent 1.2px); background-size:9px 9px; border-right:4px solid var(--dbz-ink); clip-path:polygon(0 0, 100% 0, calc(100% - 24px) 100%, 0 100%); box-shadow:14px 0 42px rgba(0,0,0,0.75); display:flex; flex-direction:column; gap:7px; overflow-y:auto; }
    .dbz-logo-title { font-family:var(--dbz-display); font-size:22px; line-height:1.02; letter-spacing:0.04em; color:#fff; text-transform:uppercase; transform:skewX(-7deg); text-shadow:3px 3px 0 var(--dbz-ink); }
    .dbz-logo-title span { color:var(--dbz-gold-hi); }
    .dbz-mode-nav { display:grid; grid-template-columns:repeat(3,1fr); gap:5px; }
    .dbz-tab { padding:6px 5px; border:2px solid var(--dbz-ink); clip-path:var(--dbz-plate-sm); background:#11192e; color:#cbd5e1; font-family:var(--dbz-ui); font-weight:800; font-size:9.5px; letter-spacing:0.07em; text-transform:uppercase; cursor:pointer; }
    .dbz-tab.active { background:linear-gradient(120deg,#f97316,#fde047); color:#080a10; }
    .dbz-sec-label { font-family:var(--dbz-display); font-size:9.5px; letter-spacing:0.13em; color:var(--dbz-cyan); text-transform:uppercase; margin:2px 0; display:flex; justify-content:space-between; align-items:center; }
    .dbz-pill-row { display:flex; flex-wrap:wrap; gap:5px; }
    .dbz-pill { flex:1; min-width:66px; padding:5px 6px; border:2px solid var(--dbz-ink); clip-path:var(--dbz-plate-sm); background:#121a2f; color:#cbd5e1; font-family:var(--dbz-ui); font-size:9.5px; font-weight:800; text-transform:uppercase; cursor:pointer; text-align:center; }
    .dbz-pill.active { background:linear-gradient(120deg,#0284c7,#38bdf8); color:#080a10; }
    .dbz-pill.gold.active { background:linear-gradient(120deg,#f97316,#fde047); color:#080a10; }
    .dbz-btn { cursor:pointer; padding:10px 16px; border:3px solid var(--dbz-ink); clip-path:var(--dbz-plate); background:linear-gradient(120deg,#f97316 0%,#fde047 100%); color:#080a10; font-family:var(--dbz-display); font-size:14px; letter-spacing:0.09em; text-transform:uppercase; box-shadow:4px 4px 0 var(--dbz-ink); }
    .dbz-btn:disabled { opacity:0.45; cursor:not-allowed; }
    .dbz-btn.sec { background:#11192e; color:#f8fafc; border-left:5px solid var(--dbz-cyan); font-family:var(--dbz-ui); font-weight:800; font-size:11px; padding:8px 12px; }
    .dbz-input { padding:7px 10px; border:2.5px solid var(--dbz-ink); border-bottom:2.5px solid var(--dbz-cyan); clip-path:var(--dbz-plate-sm); background:#090d18; color:#f8fafc; font-family:var(--dbz-display); font-size:12px; letter-spacing:0.12em; width:108px; text-transform:uppercase; outline:none; }
    .dbz-input-wide { width:100%; box-sizing:border-box; padding:6px 10px; border:2px solid var(--dbz-ink); border-bottom:2px solid var(--dbz-cyan); clip-path:var(--dbz-plate-sm); background:#090d18; color:#e2e8f0; font-family:var(--dbz-ui); font-size:10px; font-weight:700; outline:none; }
    .dbz-badge { display:inline-block; padding:1px 6px; clip-path:var(--dbz-plate-sm); font-family:var(--dbz-display); font-size:8px; letter-spacing:0.08em; text-transform:uppercase; border:1px solid var(--dbz-ink); }
    .dbz-badge.boss { background:linear-gradient(90deg,#dc2626,#f97316); color:#fff; }
    .dbz-badge.whatif { background:linear-gradient(90deg,#f59e0b,#fde047); color:#080a10; }
    .dbz-badge.rank { background:linear-gradient(90deg,#f97316,#fde047); color:#080a10; }
    .dbz-bind-row { display:flex; justify-content:space-between; align-items:center; padding:4px 8px; background:#10172b; font-size:10.5px; font-weight:700; border:1.5px solid var(--dbz-ink); border-left:3px solid var(--dbz-cyan); }
    .dbz-bind-btn { padding:3px 9px; clip-path:var(--dbz-plate-sm); background:#18233e; border:1.5px solid var(--dbz-ink); color:var(--dbz-gold-hi); font-family:var(--dbz-display); font-size:9.5px; cursor:pointer; }
    .dbz-bind-btn.listening { background:#f97316; color:#080a10; }

    .dbz-ko-overlay { position:fixed; inset:0; z-index:42; display:none; align-items:flex-end; justify-content:center; padding:0 18px 28px; pointer-events:none; background:linear-gradient(180deg, rgba(6,9,18,0.0) 32%, rgba(6,9,18,0.84) 100%); }
    .dbz-ko-card { pointer-events:auto; width:600px; max-width:94vw; padding:18px 22px; background-color:rgba(9,13,24,0.96); background-image:radial-gradient(rgba(255,255,255,0.06) 1.2px, transparent 1.2px); background-size:9px 9px; border:3px solid var(--dbz-ink); border-top:5px solid var(--dbz-gold-hi); box-shadow:7px 7px 0 var(--dbz-ink); display:flex; flex-direction:column; gap:10px; }
    .dbz-ko-card.defeat { border-top-color:#ef4444; }
    .dbz-ko-header { display:flex; align-items:center; justify-content:space-between; gap:12px; }
    .dbz-ko-title { font-family:var(--dbz-display); font-size:28px; letter-spacing:0.08em; text-transform:uppercase; color:var(--dbz-gold-hi); transform:skewX(-7deg); text-shadow:3px 3px 0 var(--dbz-ink); }
    .dbz-ko-card.defeat .dbz-ko-title { color:#fca5a5; }
    .dbz-rank-badge { font-family:var(--dbz-display); font-size:34px; line-height:1; padding:6px 16px; clip-path:var(--dbz-plate-sm); background:linear-gradient(135deg,#f97316,#fde047); color:#080a10; border:2.5px solid var(--dbz-ink); }
    .dbz-ko-sub { font-size:11px; font-weight:800; letter-spacing:0.12em; color:#cbd5e1; text-transform:uppercase; }
    .dbz-ko-stats { display:flex; flex-wrap:wrap; gap:6px; }
    .dbz-ko-pill { padding:4px 10px; clip-path:var(--dbz-plate-sm); background:#131c33; border:1.5px solid var(--dbz-ink); border-left:3px solid var(--dbz-cyan); font-size:10px; font-weight:800; color:#e2e8f0; text-transform:uppercase; }
    .dbz-ko-pill.gold { border-left-color:var(--dbz-gold-hi); color:var(--dbz-gold-hi); }
    .dbz-ko-actions { display:flex; gap:8px; flex-wrap:wrap; margin-top:2px; }
    .dbz-ko-actions .dbz-btn { flex:1; min-width:120px; padding:10px 14px; font-size:12px; }

    /* Mobile Touch Controls (390x844 Zero-Overlap Layout) */
    .dbz-touch-pad { display:none; position:fixed; inset:0; pointer-events:none; z-index:30; }
    .dbz-stick-zone { position:fixed; bottom:18px; left:12px; width:118px; height:118px; border-radius:50%; background:rgba(9,13,24,0.62); border:2.5px solid var(--dbz-ink); box-shadow:0 0 0 2px rgba(249,115,22,0.55); pointer-events:auto; touch-action:none; }
    .dbz-stick-knob { position:absolute; left:50%; top:50%; width:46px; height:46px; margin:-23px 0 0 -23px; border-radius:50%; background:linear-gradient(135deg,#f97316,#fde047); border:2px solid var(--dbz-ink); pointer-events:none; }
    .dbz-touch-vert { position:fixed; bottom:146px; left:14px; display:flex; gap:6px; pointer-events:auto; }
    .dbz-touch-right { position:fixed; bottom:16px; right:10px; display:grid; grid-template-columns:repeat(3,54px); gap:5px; pointer-events:auto; }
    .dbz-tbtn { height:40px; clip-path:var(--dbz-plate-sm); border:2px solid var(--dbz-ink); background:rgba(9,13,24,0.9); color:#f8fafc; font-family:var(--dbz-display); font-size:9px; letter-spacing:0.05em; cursor:pointer; }
    .dbz-tbtn.gold { border-bottom:2.5px solid var(--dbz-orange); color:var(--dbz-gold-hi); }
    .dbz-tbtn.cyan { border-bottom:2.5px solid var(--dbz-cyan); color:#7dd3fc; }
    .dbz-tbtn.red { border-bottom:2.5px solid #ef4444; color:#fca5a5; }
    .dbz-mobile-menu-btn { display:none; position:fixed; top:56px; left:50%; transform:translateX(-50%); z-index:34; pointer-events:auto; cursor:pointer; padding:3px 12px; border:2px solid var(--dbz-ink); clip-path:var(--dbz-plate-sm); background:rgba(9,13,24,0.92); color:var(--dbz-gold-hi); font-family:var(--dbz-display); font-size:9.5px; letter-spacing:0.1em; }

    @media (max-width: 760px) {
      .dbz-side-stack { top:8px; left:4px; width:calc(50% - 26px); max-width:calc(50% - 26px); }
      .dbz-side-stack.right { left:auto; right:4px; }
      .dbz-center-top { top:6px; }
      .dbz-fighter-card { padding:3px 4px; gap:3px; clip-path:var(--dbz-plate-sm); }
      .dbz-fighter-card.right { padding:3px 4px; }
      .dbz-portrait-frame { width:26px; height:26px; padding:1px; }
      .dbz-ki-arc-wrap { width:28px; height:28px; }
      .dbz-ki-arc-svg { width:28px; height:28px; }
      .dbz-ki-arc-num { font-size:8px; }
      .dbz-name-row { gap:3px; }
      .dbz-fname { font-size:8.5px; letter-spacing:0.01em; overflow:visible; text-overflow:clip; }
      .dbz-ssj-tag, .dbz-spark-tag { font-size:6.5px; padding:0 3px; letter-spacing:0.02em; }
      .dbz-hp-track { height:9px; }
      .dbz-hp-pip { width:8px; height:3px; }
      .dbz-stock-pip { width:6px; height:6px; }
      .dbz-timer-box { font-size:15px; padding:2px 6px; }
      .dbz-net-pill { margin-top:26px; font-size:8px; padding:1px 6px; }
      .dbz-skill-dock, .dbz-fly-pill, .dbz-fps-badge, .dbz-banter-pill, .dbz-onboarding-ribbon, .dbz-radial-wheel { display:none !important; }
      .dbz-touch-pad { display:block; }
      .dbz-mobile-menu-btn { display:block; top:50px; }
      .dbz-blade { width:100vw; max-width:100vw; clip-path:none; padding:14px 12px; }
      .dbz-callout { top:17%; font-size:20px; }
      .dbz-context-prompt { bottom:168px; font-size:11px; }
      .dbz-subtitle-bar { bottom:198px; font-size:10px; max-width:92vw; }
      .dbz-cinema-slash { padding:6px 14px; }
      .dbz-cinema-matchup { font-size:16px; gap:8px; }
    }
  `;
  document.head.appendChild(style);
}
