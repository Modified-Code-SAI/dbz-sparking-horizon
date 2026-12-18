/**
 * Responsive 390x844 Mobile Touch Ergonomics (v17.0 Zero-Overlap Layout):
 * Floating Virtual Thumbstick (12% inner deadzone, clamped saturation ring)
 * + Compact Ascend/Dive/Fly bar (left) + 3x3 Manga-Ink Combat Cluster (right:
 * Rush, Ki, Beam, Guard/Vanish, Special, Dash, Sparking Charge, Revenge Counter, Transform).
 * Zero emojis, zero overlap with top HP gauges or center combat viewport.
 */

export function buildMobileTouchPadMarkup() {
  return `
    <div class="dbz-touch-pad" id="dbz-touch-pad">
      <div class="dbz-touch-vert">
        <button class="dbz-tbtn cyan" style="width:44px;height:34px;" data-t="ascend" type="button">UP</button>
        <button class="dbz-tbtn" style="width:44px;height:34px;" data-t="dive" type="button">DIVE</button>
        <button class="dbz-tbtn" style="width:40px;height:34px;" data-t="toggleFly" type="button">FLY</button>
      </div>
      <div class="dbz-stick-zone" id="dbz-stick-zone">
        <div class="dbz-stick-knob" id="dbz-stick-knob"></div>
      </div>
      <div class="dbz-touch-right">
        <button class="dbz-tbtn gold" data-t="attack" type="button">RUSH</button>
        <button class="dbz-tbtn cyan" data-t="ki" type="button">KI</button>
        <button class="dbz-tbtn gold" data-t="beam" type="button">BEAM</button>
        <button class="dbz-tbtn" data-t="guard" type="button">GUARD</button>
        <button class="dbz-tbtn cyan" data-t="special" type="button">SPEC</button>
        <button class="dbz-tbtn" data-t="dash" type="button">DASH</button>
        <button class="dbz-tbtn gold" data-t="charge" type="button">SPARK</button>
        <button class="dbz-tbtn red" data-t="revenge" type="button">RVG</button>
        <button class="dbz-tbtn gold" data-t="transform" type="button">AWKN</button>
      </div>
    </div>
  `;
}

export function bindMobileTouchControls(rootEl, onTouchInput, onAnalogMove) {
  rootEl.querySelectorAll('[data-t]').forEach((btn) => {
    const key = btn.dataset.t;
    const down = (e) => {
      e.preventDefault();
      onTouchInput(key, true);
    };
    const up = (e) => {
      e.preventDefault();
      onTouchInput(key, false);
    };
    btn.addEventListener('pointerdown', down);
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointerleave', up);
    btn.addEventListener('pointercancel', up);
  });

  const zone = rootEl.querySelector('#dbz-stick-zone');
  const knob = rootEl.querySelector('#dbz-stick-knob');
  if (!zone || !knob) return;

  let activePtr = null;
  let originX = 0;
  let originY = 0;
  const maxR = 40;

  const updateStick = (clientX, clientY) => {
    let dx = clientX - originX;
    let dy = clientY - originY;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    knob.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
    const nx = dx / maxR;
    const ny = -dy / maxR;
    const dead = 0.12;
    const outX = Math.abs(nx) < dead ? 0 : nx;
    const outZ = Math.abs(ny) < dead ? 0 : ny;
    onAnalogMove(outX, outZ);
  };

  zone.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    activePtr = e.pointerId;
    const rect = zone.getBoundingClientRect();
    originX = rect.left + rect.width * 0.5;
    originY = rect.top + rect.height * 0.5;
    zone.setPointerCapture?.(e.pointerId);
    updateStick(e.clientX, e.clientY);
  });

  zone.addEventListener('pointermove', (e) => {
    if (activePtr !== e.pointerId) return;
    e.preventDefault();
    updateStick(e.clientX, e.clientY);
  });

  const endStick = (e) => {
    if (activePtr !== e.pointerId) return;
    activePtr = null;
    knob.style.transform = 'translate3d(0px, 0px, 0)';
    onAnalogMove(0, 0);
  };
  zone.addEventListener('pointerup', endStick);
  zone.addEventListener('pointercancel', endStick);
}
