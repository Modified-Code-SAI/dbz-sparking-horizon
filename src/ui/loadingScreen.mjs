/**
 * Instant 0ms Manga Boot Loader & Angled Ink-Slash Battle Transition Controller (v18.0).
 * Pairs with inline `#dbz-boot-loader` in `index.html` so users never see a blank screen.
 * Exports headless-safe `createLoadingScreenController()` + DOM-bound `createLoadingScreen()`.
 */

const EMOJI_RE = /\p{Extended_Pictographic}/gu;
const stripEmojis = (txt) => String(txt || '').replace(EMOJI_RE, '').trim();

let _singletonInstance = null;

function isAgentModeActive() {
  if (typeof window === 'undefined') return false;
  try {
    const q = new URLSearchParams(window.location?.search || '');
    return q.get('agent') === '1' || q.has('lookdev') || q.has('capture_all');
  } catch (_) {
    return false;
  }
}

export function createLoadingScreenController({
  initialPct = 8,
  initialLabel = 'INITIALIZING ARENA...',
} = {}) {
  const state = {
    visible: true,
    wiping: false,
    hidden: false,
    progressPct: Math.max(0, Math.min(100, Math.round(initialPct))),
    label: stripEmojis(initialLabel) || 'INITIALIZING ARENA...',
    transition: { active: false, wiping: false, title: '', sub: '', durationMs: 0 },
  };

  return {
    getState() {
      return { ...state, transition: { ...state.transition } };
    },
    setProgress(pct, label) {
      const clamped = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
      state.progressPct = clamped;
      if (label !== undefined && label !== null) {
        const clean = stripEmojis(label);
        if (clean) state.label = clean;
      }
      if (clamped < 100 && state.hidden) {
        state.visible = true;
        state.wiping = false;
        state.hidden = false;
      }
      return this.getState();
    },
    beginHideWipe() {
      if (state.hidden) return this.getState();
      state.progressPct = 100;
      state.wiping = true;
      return this.getState();
    },
    completeHide() {
      state.visible = false;
      state.wiping = false;
      state.hidden = true;
      return this.getState();
    },
    beginBattleTransition(title = 'BATTLE START', sub = '', durationMs = 850) {
      state.transition = {
        active: true,
        wiping: false,
        title: stripEmojis(title).toUpperCase() || 'BATTLE START',
        sub: stripEmojis(sub).toUpperCase(),
        durationMs: Math.max(150, Math.min(4000, Math.round(Number(durationMs) || 850))),
      };
      return this.getState();
    },
    beginBattleTransitionWipe() {
      if (!state.transition.active) return this.getState();
      state.transition.wiping = true;
      return this.getState();
    },
    endBattleTransition() {
      state.transition.active = false;
      state.transition.wiping = false;
      return this.getState();
    },
  };
}

export function createLoadingScreen({ singleton = true } = {}) {
  if (singleton && _singletonInstance) return _singletonInstance;

  const ctrl = createLoadingScreenController();
  let hideTimer = null;
  let transWipeTimer = null;
  let transEndTimer = null;

  const getEl = (id) => (typeof document !== 'undefined' ? document.getElementById(id) : null);

  const syncLoaderDom = () => {
    const el = getEl('dbz-boot-loader');
    if (!el) return;
    const st = ctrl.getState();
    const fill = el.querySelector('#dbz-boot-bar-fill');
    const lbl = el.querySelector('#dbz-boot-label');
    const pctEl = el.querySelector('#dbz-boot-pct');
    if (fill) fill.style.width = `${st.progressPct}%`;
    if (lbl) lbl.textContent = st.label;
    if (pctEl) pctEl.textContent = `${st.progressPct}%`;
    if (st.hidden) {
      el.style.display = 'none';
      el.classList.remove('wipe-out');
      el.setAttribute('aria-hidden', 'true');
    } else if (st.visible) {
      el.style.display = 'flex';
      el.setAttribute('aria-hidden', 'false');
    }
  };

  const isInstant = (immediate = false) =>
    immediate ||
    isAgentModeActive() ||
    (typeof document !== 'undefined' && document.body?.classList?.contains('dbz-reduced-flash'));

  const api = {
    getState: () => ctrl.getState(),

    setProgress(pct, label) {
      const next = ctrl.setProgress(pct, label);
      syncLoaderDom();
      return next;
    },

    hideWithWipe({ immediate = false } = {}) {
      if (ctrl.getState().hidden) return Promise.resolve();
      clearTimeout(hideTimer);
      ctrl.beginHideWipe();
      syncLoaderDom();

      const el = getEl('dbz-boot-loader');
      if (!el || isInstant(immediate)) {
        ctrl.completeHide();
        syncLoaderDom();
        return Promise.resolve();
      }
      el.classList.add('wipe-out');
      return new Promise((resolve) => {
        hideTimer = setTimeout(() => {
          hideTimer = null;
          ctrl.completeHide();
          syncLoaderDom();
          resolve();
        }, 470);
      });
    },

    showBattleTransition(title = 'BATTLE START', sub = '', durationMs = 850) {
      clearTimeout(transWipeTimer);
      clearTimeout(transEndTimer);
      const next = ctrl.beginBattleTransition(title, sub, durationMs);
      const el = getEl('dbz-battle-transition');

      if (!el || isInstant(false)) {
        ctrl.endBattleTransition();
        if (el) {
          el.classList.remove('active', 'wipe-out');
          el.style.display = 'none';
        }
        return Promise.resolve();
      }

      const tEl = el.querySelector('#dbz-bt-title');
      const sEl = el.querySelector('#dbz-bt-sub');
      if (tEl) tEl.textContent = next.transition.title;
      if (sEl) {
        sEl.textContent = next.transition.sub;
        sEl.style.display = next.transition.sub ? 'block' : 'none';
      }

      el.classList.remove('wipe-out');
      el.style.display = 'flex';
      void el.offsetWidth;
      el.classList.add('active');
      el.setAttribute('aria-hidden', 'false');

      const holdMs = Math.max(180, next.transition.durationMs - 340);
      return new Promise((resolve) => {
        transWipeTimer = setTimeout(() => {
          ctrl.beginBattleTransitionWipe();
          el.classList.add('wipe-out');
          transEndTimer = setTimeout(() => {
            ctrl.endBattleTransition();
            el.classList.remove('active', 'wipe-out');
            el.style.display = 'none';
            el.setAttribute('aria-hidden', 'true');
            resolve();
          }, 350);
        }, holdMs);
      });
    },
  };

  if (singleton) _singletonInstance = api;
  return api;
}
