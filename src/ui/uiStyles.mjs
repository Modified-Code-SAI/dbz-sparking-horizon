/**
 * AAA Anime Kinetic UI/UX Stylesheet (Plate 06 Parity: 06_ui_hud_and_menu_design.png).
 * Enforces: slanted obsidian-glass left-blade with amber/cyan chamfered trim,
 * zero native OS dropdowns, >= 85% open combat viewport, <= 18% HUD area,
 * top-center 180 match timer, team bench portraits, kinetic combo counter,
 * voice captions, colorblind gauge tokens, and 390x844 mobile virtual thumbstick.
 */

export function injectDBZStudioStyles() {
  if (!document.getElementById('dbz-aaa-fonts')) {
    const link = document.createElement('link');
    link.id = 'dbz-aaa-fonts';
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=Chakra+Petch:ital,wght@0,600;0,700;1,700&family=Russo+One&display=swap';
    document.head.appendChild(link);
  }
  if (document.getElementById('dbz-aaa-hud-styles')) return;

  const style = document.createElement('style');
  style.id = 'dbz-aaa-hud-styles';
  style.textContent = `
    :root {
      --dbz-display: 'Russo One', 'Chakra Petch', sans-serif;
      --dbz-ui: 'Chakra Petch', sans-serif;
      --dbz-gold: #f59e0b;
      --dbz-gold-hi: #fde047;
      --dbz-cyan: #38bdf8;
      --dbz-hp-p0: linear-gradient(90deg,#16a34a 0%,#4ade80 68%,#dcfce7 100%);
      --dbz-hp-p1: linear-gradient(90deg,#dc2626 0%,#f97316 68%,#fde047 100%);
      --dbz-tele-gold: #fde047;
      --dbz-tele-red: #ef4444;
      --dbz-boss-stagger: linear-gradient(90deg,#f59e0b 0%,#fde047 75%,#ffffff 100%);
      --dbz-plate: polygon(14px 0%, 100% 0%, calc(100% - 14px) 100%, 0% 100%);
      --dbz-plate-sm: polygon(8px 0%, 100% 0%, calc(100% - 8px) 100%, 0% 100%);
    }
    body.cb-protanopia {
      --dbz-hp-p0: linear-gradient(90deg,#0284c7 0%,#38bdf8 68%,#e0f2fe 100%);
      --dbz-hp-p1: linear-gradient(90deg,#b45309 0%,#f59e0b 68%,#fef3c7 100%);
      --dbz-tele-gold: #38bdf8;
      --dbz-tele-red: #facc15;
    }
    body.cb-deuteranopia {
      --dbz-hp-p0: linear-gradient(90deg,#0284c7 0%,#38bdf8 68%,#e0f2fe 100%);
      --dbz-hp-p1: linear-gradient(90deg,#d97706 0%,#fbbf24 68%,#fef9c3 100%);
      --dbz-tele-gold: #38bdf8;
      --dbz-tele-red: #f97316;
    }
    body.cb-tritanopia {
      --dbz-hp-p0: linear-gradient(90deg,#0d9488 0%,#2dd4bf 68%,#ccfbf1 100%);
      --dbz-hp-p1: linear-gradient(90deg,#be123c 0%,#fb7185 68%,#ffe4e6 100%);
      --dbz-tele-gold: #2dd4bf;
      --dbz-tele-red: #f43f5e;
    }
    body.dbz-reduced-flash *, body.dbz-reduced-flash *::before, body.dbz-reduced-flash *::after {
      animation-duration: 0.01ms !important;
      animation-iteration-count: 1 !important;
    }

    .dbz-root { position:fixed; inset:0; pointer-events:none; z-index:20; font-family:var(--dbz-ui); color:#f8fafc; user-select:none; }

    /* === TOP CORNER COMBAT GAUGES + TOP-CENTER 180 TIMER (PLATE 06) === */
    .dbz-top-hud { position:fixed; inset:0; pointer-events:none; }
    .dbz-side-stack { position:fixed; top:12px; left:16px; display:flex; flex-direction:column; gap:5px; width:310px; max-width:36vw; }
    .dbz-side-stack.right { left:auto; right:16px; align-items:flex-end; }
    .dbz-center-top { position:fixed; top:10px; left:50%; transform:translateX(-50%); display:flex; flex-direction:column; align-items:center; gap:4px; }
    .dbz-fighter-card {
      display:flex; align-items:center; gap:10px; padding:7px 14px 7px 10px; width:100%;
      background:linear-gradient(135deg, rgba(6,10,20,0.90), rgba(15,23,42,0.76));
      border-left:4px solid var(--dbz-gold); border-top:1px solid rgba(251,191,36,0.38);
      clip-path:var(--dbz-plate); box-shadow:0 8px 28px rgba(0,0,0,0.52); backdrop-filter:blur(8px);
    }
    .dbz-fighter-card.right {
      flex-direction:row-reverse; text-align:right; padding:7px 10px 7px 14px;
      border-left:none; border-right:4px solid var(--dbz-cyan); border-top-color:rgba(56,189,248,0.38);
    }
    .dbz-fighter-card.awakened { border-color:var(--dbz-gold-hi); box-shadow:0 0 24px rgba(251,191,36,0.45), 0 8px 28px rgba(0,0,0,0.55); }
    .dbz-portrait-frame {
      position:relative; width:52px; height:52px; flex-shrink:0;
      clip-path:polygon(10% 0%, 100% 0%, 90% 100%, 0% 100%);
      background:linear-gradient(135deg, #f59e0b, #ea580c); padding:2px;
    }
    .dbz-fighter-card.right .dbz-portrait-frame { background:linear-gradient(135deg, #38bdf8, #818cf8); }
    .dbz-portrait { width:100%; height:100%; object-fit:cover; object-position:center 18%; display:block; background:#0b1120; clip-path:polygon(10% 0%, 100% 0%, 90% 100%, 0% 100%); }
    .dbz-bars { flex:1; min-width:0; }
    .dbz-name-row { display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:4px; }
    .dbz-fighter-card.right .dbz-name-row { flex-direction:row-reverse; }
    .dbz-fname { font-family:var(--dbz-display); font-size:13px; letter-spacing:0.06em; text-transform:uppercase; color:#fff; text-shadow:0 2px 6px rgba(0,0,0,0.85); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .dbz-ssj-tag { display:none; padding:1px 6px; clip-path:var(--dbz-plate-sm); background:linear-gradient(90deg,#f59e0b,#fef08a); color:#090d16; font-size:9px; font-weight:800; letter-spacing:0.08em; flex-shrink:0; }
    .dbz-hp-track { position:relative; height:12px; background:rgba(15,23,42,0.88); transform:skewX(-12deg); overflow:hidden; margin-bottom:5px; border:1px solid rgba(255,255,255,0.2); }
    .dbz-hp-trail { position:absolute; inset:0; width:100%; background:#fefce8; transition:width 0.45s cubic-bezier(0.22,1,0.36,1); }
    .dbz-hp-fill { position:absolute; inset:0; width:100%; background:var(--dbz-hp-p0); transition:width 0.07s linear; }
    .dbz-hp-fill.rival { background:var(--dbz-hp-p1); }
    .dbz-ki-row { display:flex; align-items:center; gap:8px; }
    .dbz-fighter-card.right .dbz-ki-row { flex-direction:row-reverse; }
    .dbz-ki-track { flex:1; height:7px; background:rgba(15,23,42,0.88); transform:skewX(-12deg); overflow:hidden; position:relative; border:1px solid rgba(56,189,248,0.32); }
    .dbz-ki-fill { position:absolute; inset:0; width:50%; background:linear-gradient(90deg,#0284c7 0%,#38bdf8 60%,#fef08a 100%); transition:width 0.06s linear; }
    .dbz-ki-fill.maxed { background:linear-gradient(90deg,#f59e0b,#fde047,#fff); box-shadow:0 0 10px #fde047; }
    .dbz-stocks { display:flex; gap:4px; }
    .dbz-stock-pip { width:9px; height:9px; transform:rotate(45deg); background:rgba(255,255,255,0.12); border:1px solid rgba(251,191,36,0.45); transition:all 0.18s ease; }
    .dbz-stock-pip.on { background:var(--dbz-gold-hi); border-color:#fff; box-shadow:0 0 8px var(--dbz-gold); }

    /* Team Battle Bench Reserve Portraits */
    .dbz-bench-row { display:none; gap:6px; padding-left:10px; pointer-events:auto; }
    .dbz-side-stack.right .dbz-bench-row { padding-left:0; padding-right:10px; justify-content:flex-end; }
    .dbz-bench-pill {
      display:flex; align-items:center; gap:5px; padding:3px 7px; clip-path:var(--dbz-plate-sm);
      background:rgba(6,10,20,0.82); border:1px solid rgba(251,191,36,0.36); cursor:pointer;
    }
    .dbz-bench-pill.ko { opacity:0.38; filter:grayscale(1); cursor:default; }
    .dbz-bench-pill img { width:24px; height:24px; object-fit:cover; object-position:center 18%; border-radius:2px; }
    .dbz-bench-hp { width:38px; height:4px; background:rgba(15,23,42,0.9); overflow:hidden; }
    .dbz-bench-hp > div { height:100%; background:#4ade80; }
    .dbz-bench-key { font-size:9px; font-weight:800; color:var(--dbz-gold-hi); }

    /* Top-Center Match Timer + Lock-On Pill */
    .dbz-timer-box {
      font-family:var(--dbz-display); font-size:28px; line-height:1; letter-spacing:0.06em; color:#fff;
      text-shadow:0 3px 14px rgba(0,0,0,0.92), 0 0 14px rgba(56,189,248,0.4);
      padding:2px 14px; background:rgba(6,10,20,0.68); clip-path:var(--dbz-plate-sm);
      border-bottom:2px solid var(--dbz-gold); font-variant-numeric:tabular-nums;
    }
    .dbz-timer-box.urgent { color:#fda4af; border-bottom-color:#ef4444; text-shadow:0 0 18px rgba(239,68,68,0.85); }
    .dbz-fly-pill {
      padding:3px 11px; clip-path:var(--dbz-plate-sm); background:rgba(6,10,20,0.78);
      border:1px solid rgba(251,191,36,0.5); font-family:var(--dbz-display); font-size:9px;
      letter-spacing:0.1em; color:var(--dbz-gold-hi); pointer-events:auto; cursor:pointer; text-transform:uppercase;
    }
    .dbz-fly-pill.free { border-color:var(--dbz-cyan); color:#7dd3fc; }
    .dbz-fps-badge {
      padding:2px 9px; clip-path:var(--dbz-plate-sm); background:rgba(6,10,20,0.74);
      border:1px solid rgba(56,189,248,0.35); font-size:9px; font-weight:700; color:#7dd3fc;
      display:none; pointer-events:auto; cursor:pointer;
    }

    /* Compact 3-Pip Dragon Ball Indicator (inside side stacks — 0 overlap!) */
    .dbz-dball-row { display:none; align-items:center; gap:5px; padding-left:10px; }
    .dbz-side-stack.right .dbz-dball-row { padding-left:0; padding-right:10px; justify-content:flex-end; }
    .dbz-dball-pip {
      width:11px; height:11px; border-radius:50%;
      background:rgba(15,23,42,0.78); border:1px solid rgba(245,158,11,0.45);
      box-shadow:inset 0 0 3px rgba(0,0,0,0.7); transition:transform 0.16s ease, box-shadow 0.16s ease;
    }
    .dbz-dball-pip.on {
      background:radial-gradient(circle at 35% 30%, #fef08a 0%, #f59e0b 65%, #c2410c 100%);
      border-color:#fef9c3; box-shadow:0 0 8px rgba(251,191,36,0.85); transform:scale(1.08);
    }
    .dbz-dball-surge {
      display:none; padding:1px 6px; clip-path:var(--dbz-plate-sm);
      background:linear-gradient(90deg,#f59e0b,#fde047); color:#090d16;
      font-family:var(--dbz-display); font-size:8px; letter-spacing:0.1em;
    }
    .dbz-dball-row.surge .dbz-dball-surge { display:inline-block; }

    /* Compact Top-Center Raid Boss Phase & Stagger-Break Bar (inside center-top, visible only on raidBoss.active) */
    .dbz-boss-bar {
      display:none; flex-direction:column; gap:3px; width:212px; padding:4px 10px;
      background:rgba(6,10,20,0.86); border-left:3px solid var(--dbz-tele-red); border-right:3px solid var(--dbz-gold);
      clip-path:var(--dbz-plate-sm); box-shadow:0 6px 20px rgba(0,0,0,0.6);
    }
    .dbz-boss-bar.broken { border-left-color:var(--dbz-cyan); border-right-color:var(--dbz-gold-hi); box-shadow:0 0 18px rgba(56,189,248,0.5); }
    .dbz-boss-head { display:flex; justify-content:space-between; align-items:center; font-family:var(--dbz-display); font-size:9px; letter-spacing:0.09em; color:#fde047; }
    .dbz-boss-phase { color:#7dd3fc; }
    .dbz-boss-stagger-track { width:100%; height:5px; background:rgba(15,23,42,0.92); transform:skewX(-12deg); overflow:hidden; border:1px solid rgba(255,255,255,0.22); }
    .dbz-boss-stagger-fill { height:100%; width:100%; background:var(--dbz-boss-stagger); transition:width 0.08s linear; }
    .dbz-boss-bar.broken .dbz-boss-stagger-fill { background:linear-gradient(90deg,#38bdf8,#ffffff); }

    /* Non-Blocking Rival Banter Corner Comms Pill (Bottom-Left Safe Gutter) */
    .dbz-banter-pill {
      position:fixed; bottom:18px; left:18px; z-index:26; display:none; align-items:center; gap:8px;
      max-width:270px; padding:5px 11px 5px 7px; clip-path:var(--dbz-plate-sm);
      background:linear-gradient(135deg, rgba(6,10,20,0.90), rgba(15,23,42,0.84));
      border-left:3px solid var(--dbz-cyan); box-shadow:0 8px 22px rgba(0,0,0,0.55); pointer-events:none;
    }
    .dbz-banter-avatar { width:28px; height:28px; flex-shrink:0; object-fit:cover; object-position:center 18%; clip-path:polygon(10% 0%,100% 0%,90% 100%,0% 100%); background:#0f172a; }
    .dbz-banter-body { display:flex; flex-direction:column; gap:1px; min-width:0; }
    .dbz-banter-speaker { font-family:var(--dbz-display); font-size:9px; letter-spacing:0.1em; color:var(--dbz-gold-hi); text-transform:uppercase; }
    .dbz-banter-lines { display:flex; flex-wrap:wrap; gap:3px; font-size:10px; font-weight:700; color:#e2e8f0; line-height:1.2; }

    /* Non-Blocking Online AI Takeover / Net Banner */
    .dbz-net-banner {
      position:fixed; top:84px; left:50%; transform:translateX(-50%); z-index:32; display:none;
      padding:4px 14px; clip-path:var(--dbz-plate-sm); background:rgba(6,10,20,0.88);
      border-left:3px solid var(--dbz-gold-hi); border-right:3px solid var(--dbz-cyan);
      font-family:var(--dbz-display); font-size:10px; letter-spacing:0.11em; color:#fde047;
      pointer-events:none; text-transform:uppercase;
    }

    /* Optional First-Run 45s Interactive Onboarding Ribbon */
    .dbz-onboarding-ribbon {
      position:fixed; bottom:68px; left:50%; transform:translateX(-50%); z-index:28;
      display:none; align-items:center; gap:8px; padding:4px 10px 4px 12px;
      background:rgba(6,10,20,0.88); border-left:3px solid var(--dbz-gold-hi); border-bottom:1px solid rgba(56,189,248,0.45);
      clip-path:var(--dbz-plate-sm); box-shadow:0 8px 24px rgba(0,0,0,0.55); pointer-events:auto;
    }
    .dbz-onboarding-ribbon.flash { border-left-color:#4ade80; box-shadow:0 0 18px rgba(74,222,128,0.45); }
    .dbz-onb-dots { display:flex; gap:4px; align-items:center; }
    .dbz-onb-dot { width:6px; height:6px; transform:rotate(45deg); background:rgba(255,255,255,0.2); display:inline-block; }
    .dbz-onb-dot.done { background:#4ade80; }
    .dbz-onb-dot.cur { background:var(--dbz-gold-hi); box-shadow:0 0 6px var(--dbz-gold); }
    .dbz-onb-step { font-size:9px; font-weight:800; color:#7dd3fc; }
    .dbz-onb-action { font-family:var(--dbz-display); font-size:11px; letter-spacing:0.08em; color:#fff; }
    .dbz-onb-key { font-family:var(--dbz-display); font-size:10px; color:var(--dbz-gold-hi); }
    .dbz-onb-time { font-size:9px; font-weight:700; color:#94a3b8; font-variant-numeric:tabular-nums; }
    .dbz-onb-skip {
      padding:2px 7px; border:1px solid rgba(255,255,255,0.24); clip-path:var(--dbz-plate-sm);
      background:rgba(15,23,42,0.92); color:#cbd5e1; font-family:var(--dbz-ui); font-size:9px; font-weight:800;
      cursor:pointer; letter-spacing:0.08em;
    }
    .dbz-onb-skip:hover { border-color:var(--dbz-gold); color:#fff; }

    /* Kinetic Gutter Combo Counter (zero center obstruction!) */
    .dbz-combo-box {
      position:fixed; left:22px; top:126px; display:none; flex-direction:column; align-items:flex-start;
      transform:skewX(-10deg); pointer-events:none; transition:transform 0.08s ease-out;
    }
    .dbz-combo-box.pop { transform:skewX(-10deg) scale(1.12); }
    .dbz-combo-hits { font-family:var(--dbz-display); font-size:36px; line-height:0.92; color:var(--dbz-gold-hi); text-shadow:0 4px 16px rgba(0,0,0,0.95), 0 0 18px rgba(245,158,11,0.65); }
    .dbz-combo-dmg { font-size:12px; font-weight:800; letter-spacing:0.12em; color:#e0f2fe; background:rgba(6,10,20,0.78); padding:2px 10px; border-left:3px solid var(--dbz-cyan); }

    /* Training Dojo Trial Bar & Input History Tape */
    .dbz-trial-bar {
      position:fixed; top:86px; left:50%; transform:translateX(-50%); display:none; align-items:center; gap:10px;
      padding:6px 16px; clip-path:var(--dbz-plate); background:rgba(6,10,20,0.88); border-left:3px solid var(--dbz-cyan);
      font-size:11px; font-weight:700; letter-spacing:0.06em; pointer-events:auto;
    }
    .dbz-input-tape {
      position:fixed; left:18px; bottom:74px; display:none; flex-direction:column; gap:3px; pointer-events:none;
    }
    .dbz-input-chip { padding:2px 8px; background:rgba(6,10,20,0.78); border-left:2px solid var(--dbz-gold); font-size:10px; font-weight:800; color:#fde047; }

    /* Voice Subtitles / Captions */
    .dbz-subtitle-bar {
      position:fixed; bottom:66px; left:50%; transform:translateX(-50%); max-width:560px;
      padding:4px 14px; background:rgba(5,9,18,0.82); border-left:3px solid var(--dbz-gold);
      font-size:12px; font-weight:700; color:#f1f5f9; letter-spacing:0.04em; text-align:center;
      display:none; pointer-events:none; border-radius:2px;
    }

    /* Achievement Unlock Toast */
    .dbz-toast {
      position:fixed; top:86px; right:20px; z-index:60; display:none; align-items:center; gap:10px;
      padding:9px 16px; clip-path:var(--dbz-plate); background:linear-gradient(135deg, rgba(15,23,42,0.95), rgba(30,41,59,0.92));
      border-left:4px solid var(--dbz-gold-hi); box-shadow:0 10px 30px rgba(0,0,0,0.65);
    }

    /* Bottom-Right SVG Skill Dock, Device Glyph Indicator, Diegetic Scouter Reticle, Callouts, Clash Banner */
    .dbz-skill-dock { position:fixed; bottom:16px; right:18px; display:flex; gap:7px; align-items:flex-end; }
    .dbz-device-pill {
      display:flex; flex-direction:column; align-items:center; justify-content:center; gap:2px;
      width:36px; height:46px; background:rgba(6,10,20,0.84); border:1px solid rgba(56,189,248,0.36);
      clip-path:polygon(6px 0%, 100% 0%, calc(100% - 6px) 100%, 0% 100%);
      color:#7dd3fc; font-size:8px; font-weight:800; letter-spacing:0.06em;
    }
    .dbz-device-pill.pad { border-color:var(--dbz-gold); color:var(--dbz-gold-hi); }
    .dbz-skill-slot {
      position:relative; width:46px; height:46px; display:flex; align-items:center; justify-content:center;
      background:rgba(6,10,20,0.84); border:1px solid rgba(255,255,255,0.22);
      clip-path:polygon(8px 0%, 100% 0%, calc(100% - 8px) 100%, 0% 100%);
      color:#e2e8f0; backdrop-filter:blur(6px);
    }
    .dbz-skill-slot.ready { border-color:var(--dbz-gold); color:var(--dbz-gold-hi); box-shadow:0 0 14px rgba(245,158,11,0.35); }
    .dbz-skill-slot.cyan.ready { border-color:var(--dbz-cyan); color:#7dd3fc; box-shadow:0 0 14px rgba(56,189,248,0.35); }
    .dbz-skill-key { position:absolute; top:2px; left:6px; font-size:8px; font-weight:800; color:var(--dbz-gold-hi); }

    .dbz-context-prompt {
      position:fixed; bottom:24px; left:50%; transform:translateX(-50%); padding:6px 18px; clip-path:var(--dbz-plate);
      background:rgba(6,10,20,0.88); border-bottom:2px solid var(--dbz-gold);
      font-family:var(--dbz-display); font-size:13px; letter-spacing:0.12em; color:#fff;
      opacity:0; transition:opacity 0.22s ease; pointer-events:none; text-transform:uppercase;
    }
    .dbz-context-prompt.show { opacity:1; }
    .dbz-callout {
      position:fixed; top:16%; left:50%; transform:translateX(-50%) skewX(-9deg); width:90vw; max-width:720px; text-align:center;
      font-family:var(--dbz-display); font-size:30px; letter-spacing:0.1em; color:var(--dbz-gold-hi);
      text-shadow:0 4px 20px rgba(0,0,0,0.95), 0 0 18px rgba(245,158,11,0.65); opacity:0; transition:opacity 0.18s ease; text-transform:uppercase; pointer-events:none;
    }
    .dbz-reticle {
      position:fixed; left:0; top:0; width:46px; height:46px; margin:-23px 0 0 -23px;
      pointer-events:none; display:none; color:rgba(253,224,71,0.88);
      filter:drop-shadow(0 0 6px rgba(245,158,11,0.75));
    }
    .dbz-reticle.tele-gold { color:var(--dbz-tele-gold); filter:drop-shadow(0 0 10px var(--dbz-tele-gold)); }
    .dbz-reticle.tele-red { color:var(--dbz-tele-red); filter:drop-shadow(0 0 12px var(--dbz-tele-red)); }
    .dbz-scouter-dist {
      position:absolute; left:50%; top:46px; transform:translateX(-50%);
      padding:0 5px; background:rgba(6,10,20,0.78); border-bottom:1px solid currentColor;
      font-family:var(--dbz-display); font-size:9px; letter-spacing:0.08em; color:currentColor;
      white-space:nowrap; font-variant-numeric:tabular-nums;
    }
    .dbz-scouter-tele { position:absolute; inset:0; display:none; align-items:center; justify-content:center; }
    .dbz-reticle.tele-gold .dbz-scouter-tele.gold { display:flex; }
    .dbz-reticle.tele-red .dbz-scouter-tele.red { display:flex; }
    .dbz-free-crosshair { position:fixed; left:50%; top:50%; width:28px; height:28px; margin:-14px 0 0 -14px; pointer-events:none; display:none; color:rgba(125,211,252,0.78); filter:drop-shadow(0 0 5px rgba(56,189,248,0.85)); }
    .dbz-clash-banner {
      position:fixed; bottom:84px; left:50%; transform:translateX(-50%); width:420px; max-width:90vw; padding:12px 20px;
      background:rgba(6,10,20,0.92); border-top:2px solid var(--dbz-gold-hi); border-bottom:2px solid var(--dbz-cyan);
      clip-path:var(--dbz-plate); display:none; flex-direction:column; align-items:center; gap:8px; pointer-events:auto; z-index:35;
    }
    .dbz-clash-title { font-family:var(--dbz-display); font-size:19px; letter-spacing:0.12em; color:var(--dbz-gold-hi); text-transform:uppercase; }
    .dbz-clash-track { width:100%; height:15px; transform:skewX(-12deg); background:#9333ea; overflow:hidden; border:1px solid rgba(255,255,255,0.45); position:relative; }
    .dbz-clash-fill { height:100%; width:50%; background:linear-gradient(90deg,#0284c7,#38bdf8,#fff); transition:width 0.05s linear; }
    .dbz-clash-marker { position:absolute; top:-2px; bottom:-2px; width:5px; background:#fff; left:50%; transform:translateX(-50%); box-shadow:0 0 12px #fff; }

    /* === PLATE-06 SLANTED OBSIDIAN-GLASS LEFT BLADE (RIGHT 65% LIVE 3D!) === */
    .dbz-blade-backdrop {
      position:fixed; inset:0; z-index:45; pointer-events:none;
      background:linear-gradient(90deg, rgba(5,9,18,0.86) 0%, rgba(5,9,18,0.45) 36%, rgba(5,9,18,0.0) 58%);
      display:flex; align-items:stretch;
    }
    .dbz-blade {
      pointer-events:auto; width:416px; max-width:94vw; padding:12px 28px 10px 18px;
      background:linear-gradient(165deg, rgba(10,16,30,0.93) 0%, rgba(7,12,24,0.86) 100%);
      border-right:3px solid rgba(245,158,11,0.75);
      clip-path:polygon(0 0, 100% 0, calc(100% - 26px) 100%, 0 100%);
      box-shadow:14px 0 42px rgba(0,0,0,0.68); backdrop-filter:blur(10px);
      display:flex; flex-direction:column; gap:6px; overflow-y:auto; scrollbar-width:thin;
    }
    .dbz-logo-kicker { font-size:9px; font-weight:700; letter-spacing:0.22em; color:var(--dbz-cyan); text-transform:uppercase; }
    .dbz-logo-title {
      font-family:var(--dbz-display); font-size:23px; line-height:1.02; letter-spacing:0.04em;
      color:#fff; text-transform:uppercase; transform:skewX(-7deg);
      text-shadow:0 4px 18px rgba(0,0,0,0.85), 0 0 24px rgba(245,158,11,0.38);
    }
    .dbz-logo-title span { color:var(--dbz-gold-hi); }
    .dbz-bp-strip { font-size:9px; font-weight:700; letter-spacing:0.09em; color:#cbd5e1; border-left:3px solid var(--dbz-gold); padding-left:8px; }

    .dbz-mode-nav { display:grid; grid-template-columns:repeat(3,1fr); gap:4px; }
    .dbz-tab {
      padding:5px 5px; border:1px solid rgba(255,255,255,0.12); clip-path:var(--dbz-plate-sm);
      background:rgba(15,23,42,0.86); color:#cbd5e1; font-family:var(--dbz-ui); font-weight:700;
      font-size:9px; letter-spacing:0.07em; text-transform:uppercase; cursor:pointer; transition:all 0.14s ease;
    }
    .dbz-tab:hover { background:rgba(30,41,59,0.96); color:#fff; border-color:rgba(251,191,36,0.5); }
    .dbz-tab.active { background:linear-gradient(135deg,#f59e0b,#ea580c); color:#090d16; font-weight:800; border-color:#fde047; }

    .dbz-sec-label { font-size:9px; font-weight:700; letter-spacing:0.15em; color:#94a3b8; text-transform:uppercase; margin:1px 0 3px; display:flex; justify-content:space-between; align-items:center; }
    .dbz-grid-6 { display:grid; grid-template-columns:repeat(3,1fr); gap:5px; margin-bottom:4px; }
    .dbz-pick {
      display:flex; flex-direction:column; align-items:center; gap:2px; padding:3px;
      clip-path:polygon(8px 0%, 100% 0%, calc(100% - 8px) 100%, 0% 100%);
      border:1px solid rgba(255,255,255,0.1); background:rgba(15,23,42,0.86); cursor:pointer;
      color:#e2e8f0; font-family:var(--dbz-ui); font-size:8.5px; font-weight:700; letter-spacing:0.05em; transition:all 0.14s ease;
    }
    .dbz-pick:hover { background:rgba(30,41,59,0.96); border-color:var(--dbz-cyan); transform:translateY(-1px); }
    .dbz-pick.active { background:linear-gradient(180deg, rgba(245,158,11,0.35), rgba(15,23,42,0.96)); color:var(--dbz-gold-hi); border-color:var(--dbz-gold-hi); }
    .dbz-pick img { width:38px; height:38px; object-fit:cover; object-position:center 18%; clip-path:polygon(8% 0%, 100% 0%, 92% 100%, 0% 100%); }

    .dbz-pill-row { display:flex; flex-wrap:wrap; gap:4px; }
    .dbz-pill {
      flex:1; min-width:68px; padding:4px 6px; border:1px solid rgba(255,255,255,0.14); clip-path:var(--dbz-plate-sm);
      background:rgba(15,23,42,0.86); color:#cbd5e1; font-family:var(--dbz-ui); font-size:9px; font-weight:700;
      text-transform:uppercase; cursor:pointer; transition:all 0.12s ease; text-align:center;
    }
    .dbz-pill.active { background:linear-gradient(135deg,#0284c7,#38bdf8); color:#06101e; border-color:#bae6fd; font-weight:800; }
    .dbz-pill.gold.active { background:linear-gradient(135deg,#f59e0b,#fde047); color:#090d16; border-color:#fff; }

    .dbz-btn {
      cursor:pointer; padding:11px 18px; border:1px solid rgba(253,224,71,0.65); clip-path:var(--dbz-plate);
      background:linear-gradient(135deg,#f59e0b 0%,#ea580c 100%); color:#090d16;
      font-family:var(--dbz-display); font-size:14px; letter-spacing:0.1em; text-transform:uppercase;
      transition:transform 0.14s ease, filter 0.14s ease; box-shadow:0 4px 18px rgba(245,158,11,0.32);
    }
    .dbz-btn:hover { transform:translateX(3px); filter:brightness(1.12); }
    .dbz-btn:disabled { opacity:0.45; cursor:not-allowed; transform:none; }
    .dbz-btn.sec {
      background:rgba(15,23,42,0.92); color:#e2e8f0; border:1px solid rgba(56,189,248,0.4); border-left:3px solid var(--dbz-cyan);
      font-family:var(--dbz-ui); font-weight:700; font-size:11px; box-shadow:none; padding:8px 12px;
    }
    .dbz-btn.sec:hover { background:rgba(30,41,59,0.96); color:#fff; }
    .dbz-input {
      padding:8px 12px; border:1px solid rgba(56,189,248,0.5); clip-path:var(--dbz-plate-sm);
      background:rgba(8,14,28,0.94); color:#f8fafc; font-family:var(--dbz-display);
      font-size:12px; letter-spacing:0.12em; width:112px; text-transform:uppercase; outline:none;
    }
    .dbz-input-wide {
      width:100%; box-sizing:border-box; padding:6px 10px; border:1px solid rgba(56,189,248,0.45);
      clip-path:var(--dbz-plate-sm); background:rgba(8,14,28,0.94); color:#e2e8f0;
      font-family:var(--dbz-ui); font-size:10px; font-weight:700; letter-spacing:0.04em; outline:none;
    }
    .dbz-badge {
      display:inline-block; padding:1px 6px; clip-path:var(--dbz-plate-sm);
      font-family:var(--dbz-display); font-size:8px; letter-spacing:0.09em; text-transform:uppercase;
    }
    .dbz-badge.boss { background:linear-gradient(90deg,#dc2626,#f97316); color:#fff; }
    .dbz-badge.whatif { background:linear-gradient(90deg,#0284c7,#38bdf8); color:#06101e; }
    .dbz-badge.rank { background:linear-gradient(90deg,#f59e0b,#fde047); color:#090d16; }
    .dbz-card-item {
      padding:8px 11px; background:rgba(15,23,42,0.88); border-left:3px solid var(--dbz-gold);
      clip-path:var(--dbz-plate-sm); display:flex; align-items:center; justify-content:space-between; gap:8px; cursor:pointer;
    }
    .dbz-card-item.active { background:rgba(30,41,59,0.96); border-left-color:var(--dbz-gold-hi); outline:1px solid rgba(253,224,71,0.45); }
    .dbz-stat-bar { height:5px; background:rgba(30,41,59,0.9); overflow:hidden; margin-top:2px; }
    .dbz-stat-bar > div { height:100%; background:linear-gradient(90deg,#f59e0b,#38bdf8); }

    /* Pause / Settings Blade & Post-Match KO / Bracket Overlay */
    #dbz-settings-blade { z-index:55; background:linear-gradient(90deg, rgba(5,9,18,0.95) 0%, rgba(5,9,18,0.80) 48%, rgba(5,9,18,0.35) 100%); backdrop-filter:blur(6px); }
    .dbz-bind-row { display:flex; justify-content:space-between; align-items:center; padding:4px 8px; background:rgba(15,23,42,0.78); font-size:11px; border-left:2px solid rgba(56,189,248,0.4); }
    .dbz-bind-btn { padding:3px 9px; clip-path:var(--dbz-plate-sm); background:rgba(30,41,59,0.95); border:1px solid var(--dbz-gold); color:var(--dbz-gold-hi); font-family:var(--dbz-display); font-size:10px; cursor:pointer; }
    .dbz-bind-btn.listening { background:#f59e0b; color:#090d16; }

    .dbz-ko-overlay {
      position:fixed; inset:0; z-index:42; display:none; align-items:flex-end; justify-content:center;
      padding:0 18px 32px; pointer-events:none; background:linear-gradient(180deg, rgba(5,9,18,0.0) 32%, rgba(5,9,18,0.82) 100%);
    }
    .dbz-ko-card {
      pointer-events:auto; width:600px; max-width:94vw; padding:18px 24px;
      background:linear-gradient(135deg, rgba(7,12,24,0.95), rgba(15,23,42,0.90));
      border-top:3px solid var(--dbz-gold-hi); border-left:4px solid var(--dbz-gold);
      clip-path:var(--dbz-plate); box-shadow:0 16px 42px rgba(0,0,0,0.75);
      display:flex; flex-direction:column; gap:10px;
    }
    .dbz-ko-card.defeat { border-top-color:#f97316; border-left-color:#ef4444; }
    .dbz-ko-header { display:flex; align-items:center; justify-content:space-between; gap:12px; }
    .dbz-ko-title { font-family:var(--dbz-display); font-size:28px; letter-spacing:0.08em; text-transform:uppercase; color:var(--dbz-gold-hi); transform:skewX(-7deg); }
    .dbz-ko-card.defeat .dbz-ko-title { color:#fca5a5; }
    .dbz-rank-badge {
      font-family:var(--dbz-display); font-size:34px; line-height:1; padding:6px 16px;
      clip-path:var(--dbz-plate-sm); background:linear-gradient(135deg,#f59e0b,#fde047); color:#090d16;
      box-shadow:0 0 20px rgba(251,191,36,0.55);
    }
    .dbz-ko-sub { font-size:11px; font-weight:700; letter-spacing:0.14em; color:#cbd5e1; text-transform:uppercase; }
    .dbz-ko-stats { display:flex; flex-wrap:wrap; gap:6px; }
    .dbz-ko-pill { padding:4px 10px; clip-path:var(--dbz-plate-sm); background:rgba(30,41,59,0.84); border-left:2px solid var(--dbz-cyan); font-size:10px; font-weight:700; color:#e2e8f0; text-transform:uppercase; }
    .dbz-ko-pill.gold { border-left-color:var(--dbz-gold-hi); color:var(--dbz-gold-hi); }
    .dbz-ko-actions { display:flex; gap:8px; flex-wrap:wrap; margin-top:2px; }
    .dbz-ko-actions .dbz-btn { flex:1; min-width:120px; padding:10px 14px; font-size:12px; }

    /* Mobile Touch Controls (Floating Thumbstick + Action Cluster) */
    .dbz-touch-pad { display:none; position:fixed; inset:0; pointer-events:none; z-index:30; }
    .dbz-stick-zone { position:fixed; bottom:20px; left:14px; width:126px; height:126px; border-radius:50%; background:rgba(6,10,20,0.48); border:2px solid rgba(251,191,36,0.45); pointer-events:auto; touch-action:none; }
    .dbz-stick-knob { position:absolute; left:50%; top:50%; width:48px; height:48px; margin:-24px 0 0 -24px; border-radius:50%; background:linear-gradient(135deg,#f59e0b,#fde047); box-shadow:0 0 14px rgba(245,158,11,0.6); pointer-events:none; }
    .dbz-touch-vert { position:fixed; bottom:154px; left:18px; display:flex; gap:6px; pointer-events:auto; }
    .dbz-touch-right { position:fixed; bottom:18px; right:12px; display:grid; grid-template-columns:repeat(3,52px); gap:6px; pointer-events:auto; }
    .dbz-tbtn { height:42px; clip-path:var(--dbz-plate-sm); border:1px solid rgba(255,255,255,0.26); background:rgba(6,10,20,0.82); color:#f8fafc; font-family:var(--dbz-ui); font-size:9px; font-weight:800; cursor:pointer; }
    .dbz-tbtn.gold { border-color:var(--dbz-gold); color:var(--dbz-gold-hi); }
    .dbz-tbtn.cyan { border-color:var(--dbz-cyan); color:#7dd3fc; }
    .dbz-mobile-menu-btn {
      display:none; position:fixed; top:64px; left:50%; transform:translateX(-50%); z-index:34;
      pointer-events:auto; cursor:pointer; padding:3px 12px; border:1px solid rgba(251,191,36,0.55);
      clip-path:var(--dbz-plate-sm); background:rgba(6,10,20,0.84); color:var(--dbz-gold-hi);
      font-family:var(--dbz-display); font-size:10px; letter-spacing:0.12em; text-transform:uppercase;
    }

    @media (max-width: 760px) {
      .dbz-side-stack { top:8px; left:6px; width:calc(50% - 34px); max-width:calc(50% - 34px); }
      .dbz-side-stack.right { left:auto; right:6px; }
      .dbz-center-top { top:8px; }
      .dbz-fighter-card { padding:4px 6px; gap:5px; }
      .dbz-fighter-card.right { padding:4px 6px; }
      .dbz-portrait-frame { width:32px; height:32px; }
      .dbz-fname { font-size:10px; }
      .dbz-timer-box { font-size:18px; padding:2px 7px; }
      .dbz-skill-dock, .dbz-fly-pill, .dbz-fps-badge, .dbz-banter-pill, .dbz-onboarding-ribbon { display:none !important; }
      .dbz-touch-pad { display:block; }
      .dbz-mobile-menu-btn { display:block; }
      .dbz-blade { width:100vw; max-width:100vw; clip-path:none; padding:16px 14px; }
      .dbz-callout { top:17%; font-size:20px; }
      .dbz-context-prompt { bottom:168px; font-size:11px; }
      .dbz-subtitle-bar { bottom:198px; font-size:10px; max-width:92vw; }
    }
  `;
  document.head.appendChild(style);
}
