/**
 * Responsive 390x844 Mobile Touch Ergonomics:
 * Floating Virtual Thumbstick (12% inner deadzone, clamped saturation ring)
 * + Dedicated Ascend/Dive + Guard/Vanish/Dash/Rush/Ki/Spec/Beam/Awaken/Tag action cluster.
 */

export function buildMobileTouchPadMarkup() {
  return `
    <div class="dbz-touch-pad" id="dbz-touch-pad">
      <div class="dbz-touch-vert">
        <button class="dbz-tbtn cyan" style="width:52px;height:36px;" data-t="ascend">UP</button>
        <button class="dbz-tbtn" style="width:52px;height:36px;" data-t="dive">DIVE</button>
      </div>
      <div class="dbz-stick-zone" id="dbz-stick-zone">
        <div class="dbz-stick-knob" id="dbz-stick-knob"></div>
      </div>
      <div class="dbz-touch-right">
        <button class="dbz-tbtn gold" data-t="attack">RUSH</button>
        <button class="dbz-tbtn cyan" data-t="ki">KI</button>
        <button class="dbz-tbtn gold" data-t="beam">BEAM</button>
        <button class="dbz-tbtn" data-t="guard">GUARD</button>
        <button class="dbz-tbtn cyan" data-t="special">SPEC</button>
        <button class="dbz-tbtn" data-t="dash">DASH</button>
        <button class="dbz-tbtn" data-t="toggleFly">FLY</button>
        <button class="dbz-tbtn" data-t="charge">CHG</button>
        <button class="dbz-tbtn gold" data-t="transform">AWKN</button>
      </div>
    </div>
  `;
}

export function bindMobileTouchControls(rootEl, onTouchInput, onAnalogMove) {
  // 1. Action buttons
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

  // 2. Smooth Floating Virtual Thumbstick (12% inner deadzone)
  const zone = rootEl.querySelector('#dbz-stick-zone');
  const knob = rootEl.querySelector('#dbz-stick-knob');
  if (!zone || !knob) return;

  let activePtr = null;
  let originX = 0;
  let originY = 0;
  const maxR = 42;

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
    const ny = -dy / maxR; // Up on screen = positive forward moveZ!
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
