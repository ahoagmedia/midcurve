/*
 * Midcurve — small DOM widgets: icons, popup menus, toasts, tool sliders and option forms.
 */
(function (AT) {
  'use strict';

  const U = AT.U;
  const UI = {};

  const ICONS = {
    normalize: '<path d="M8 1.5v13M5 4l3-3 3 3M5 12l3 3 3-3M2 8h3M11 8h3"/>',
    ghost: '<path d="M3.5 14.5V7a4.5 4.5 0 0 1 9 0v7.5l-1.8-1.4-1.6 1.4L8 13.1l-1.1 1.4-1.6-1.4z"/><circle cx="6.3" cy="7.2" r=".6" fill="currentColor"/><circle cx="9.7" cy="7.2" r=".6" fill="currentColor"/>',
    buffer: '<path d="M1.5 11c2.5-6 4.5-6 6.5-2s4 4 6.5-2" stroke-dasharray="2 2"/><path d="M1.5 9c2.5-6 4.5-6 6.5-2s4 4 6.5-2"/>',
    handles: '<circle cx="8" cy="8" r="2"/><path d="M2 11.5 6.3 8.9M9.7 7.1 14 4.5"/><circle cx="2" cy="11.5" r="1.2"/><circle cx="14" cy="4.5" r="1.2"/>',
    snap: '<path d="M4 2v6a4 4 0 0 0 8 0V2M4 2h2.5v6a1.5 1.5 0 0 0 3 0V2H12M4 5h2.5M9.5 5H12"/>',
    lattice: '<rect x="2" y="2" width="12" height="12" rx="1"/><path d="M6 2v12M10 2v12M2 6h12M2 10h12"/>',
    follow: '<path d="M6.5 9.5 9.5 6.5M7 4.5l1.5-1.5a2.8 2.8 0 0 1 4 4L11 8.5M9 11.5 7.5 13a2.8 2.8 0 0 1-4-4L5 7.5"/>',
    pin: '<path d="M10 1.5 14.5 6l-2 .5-3 3 .5 3-1.5 1.5-3-3-3.5 3.5M6 10.5 2.5 7l1.5-1.5 3 .5 3-3z"/>',
    refresh: '<path d="M13.5 8A5.5 5.5 0 1 1 11.9 4M13.5 2v3h-3"/>',
    undo: '<path d="M4 6h6.5a3.5 3.5 0 0 1 0 7H6M6.5 3.5 4 6l2.5 2.5"/>',
    redo: '<path d="M12 6H5.5a3.5 3.5 0 0 0 0 7H10M9.5 3.5 12 6 9.5 8.5"/>',
    drawer: '<rect x="1.5" y="2.5" width="13" height="11" rx="1.5"/><path d="M10 2.5v11"/>',
    channels: '<rect x="1.5" y="2.5" width="13" height="11" rx="1.5"/><path d="M6 2.5v11M2.8 5.5h1.8M2.8 8h1.8M2.8 10.5h1.8"/>',
    eye: '<path d="M1 8s2.6-4.5 7-4.5S15 8 15 8s-2.6 4.5-7 4.5S1 8 1 8z"/><circle cx="8" cy="8" r="2"/>',
    eyeOff: '<path d="M2 2l12 12M6.6 3.7A7 7 0 0 1 8 3.5C12.4 3.5 15 8 15 8a12 12 0 0 1-2.2 2.7M10.5 12a6.7 6.7 0 0 1-2.5.5C3.6 12.5 1 8 1 8a12.5 12.5 0 0 1 2.7-3"/>',
    gear: '<circle cx="8" cy="8" r="2.2"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4"/>',
    dice: '<rect x="2" y="2" width="12" height="12" rx="2.5"/><circle cx="5.5" cy="5.5" r=".8" fill="currentColor"/><circle cx="10.5" cy="10.5" r=".8" fill="currentColor"/><circle cx="8" cy="8" r=".8" fill="currentColor"/>',
    target: '<circle cx="8" cy="8" r="5"/><path d="M8 1v3M8 12v3M1 8h3M12 8h3"/>',
    chevron: '<path d="M5 6.5 8 9.5l3-3"/>',
    help: '<circle cx="8" cy="8" r="6.5"/><path d="M6.2 6.3a1.9 1.9 0 1 1 2.6 1.8c-.5.2-.8.6-.8 1.1v.4"/><circle cx="8" cy="11.6" r=".5" fill="currentColor"/>',
    fx: '<path d="M7 3.5c-1.5-.5-2.5.3-2.7 1.8L3.3 12c-.2 1.2-1 1.6-2 1.3M2.5 7h4M8.5 7l4.5 5M13 7l-4.5 5"/>',
    split: '<path d="M2 8h12M8 2v12"/>',
    display: '<circle cx="8" cy="8" r="6.2"/><path d="M8 1.8v12.4A6.2 6.2 0 0 0 8 1.8z" fill="currentColor"/>',
    // Keyframe glyphs as After Effects draws them on the timeline.
    keyBezier: '<path d="M4 3h8L8 8zM4 13h8L8 8z" fill="currentColor" stroke-width="1"/>',
    keyLinear: '<path d="M8 2.5 13.5 8 8 13.5 2.5 8z" fill="currentColor" stroke-width="1"/>',
    keyHold: '<path d="M8 2.5h5v11H8L2.5 8z" fill="currentColor" stroke-width="1"/>',
    linkDims: '<path d="M1.5 6.5c2.5-4 5-4 6.5-1.5s4 2.5 6.5-1.5M1.5 12.5c2.5-4 5-4 6.5-1.5s4 2.5 6.5-1.5"/><path d="M8 5.2v5.6" stroke-dasharray="1.2 1.3"/>',
  };

  UI.icon = (name, cls) =>
    `<svg class="ico ${cls || ''}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;

  /** Show a toggle button's state both visually (.on) and to assistive tech (aria-pressed). */
  UI.setOn = (b, on) => {
    b.classList.toggle('on', !!on);
    b.setAttribute('aria-pressed', String(!!on));
  };

  UI.el = (tag, attrs, html) => {
    const e = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach((k) => {
        if (k === 'class') e.className = attrs[k];
        else if (k === 'text') e.textContent = attrs[k];
        else if (k.startsWith('on')) e.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== undefined && attrs[k] !== null && attrs[k] !== false) e.setAttribute(k, attrs[k]);
      });
    }
    if (html !== undefined) e.innerHTML = html;
    return e;
  };

  // ------------------------------------------------------------ menus

  let openMenus = [];

  let menuReturn = null;
  UI.closeMenus = () => {
    const hadFocus = openMenus.some((m) => m.contains(document.activeElement));
    openMenus.forEach((m) => m.remove());
    openMenus = [];
    // Give focus back to where it was before the menu opened (keyboard users keep their place).
    if (hadFocus && menuReturn && menuReturn.isConnected) menuReturn.focus();
    menuReturn = null;
  };

  /** items: [{label, hint, action, checked, disabled, sep, sub:[...]}] */
  UI.menu = (x, y, items, parentMenu) => {
    if (!parentMenu) {
      UI.closeMenus();
      menuReturn = document.activeElement;
    }
    const m = UI.el('div', { class: 'menu', role: 'menu' });
    const closeSubs = () => {
      openMenus.filter((om) => om.dataset.parent === '1' && om !== m).forEach((om) => om.remove());
      openMenus = openMenus.filter((om) => om.isConnected);
    };
    items.forEach((it) => {
      if (it.sep) {
        m.appendChild(UI.el('div', { class: 'menu-sep', role: 'separator' }));
        return;
      }
      if (it.header) {
        m.appendChild(UI.el('div', { class: 'menu-header', text: it.header, role: 'presentation' }));
        return;
      }
      const checkable = typeof it.checked === 'boolean';
      const row = UI.el('div', { class: 'menu-item' + (it.disabled ? ' disabled' : ''), role: checkable ? 'menuitemcheckbox' : 'menuitem', tabindex: '-1' });
      if (checkable) row.setAttribute('aria-checked', String(it.checked));
      if (it.disabled) row.setAttribute('aria-disabled', 'true');
      if (it.sub) row.setAttribute('aria-haspopup', 'menu');
      row.innerHTML = `<span class="menu-check" aria-hidden="true">${it.checked ? '✓' : ''}</span><span class="menu-label"></span><span class="menu-hint"></span>${it.sub ? '<span class="menu-sub" aria-hidden="true">›</span>' : ''}`;
      row.querySelector('.menu-label').textContent = it.label;
      row.querySelector('.menu-hint').textContent = it.hint || '';
      if (!it.disabled) {
        if (it.sub) {
          row._open = () => {
            closeSubs();
            const r = row.getBoundingClientRect();
            const sm = UI.menu(r.right - 2, r.top - 4, it.sub, m);
            sm.dataset.parent = '1';
            sm._parentRow = row;
            return sm;
          };
          row.addEventListener('mouseenter', () => {
            row.focus();
            row._open();
          });
        } else {
          row.addEventListener('mouseenter', () => {
            row.focus();
            closeSubs();
          });
          row._open = null;
          row.addEventListener('click', (e) => {
            e.stopPropagation();
            UI.closeMenus();
            it.action && it.action();
          });
        }
      }
      m.appendChild(row);
    });
    // Keyboard: Up/Down/Home/End move, Enter/Space activate, Right opens a submenu, Left closes it.
    const rows = () => Array.prototype.filter.call(m.querySelectorAll('.menu-item'), (r) => !r.classList.contains('disabled'));
    const focusRow = (r) => r && r.focus();
    m.addEventListener('keydown', (e) => {
      const list = rows();
      const i = list.indexOf(document.activeElement);
      const row = list[i];
      let handled = true;
      if (e.key === 'ArrowDown') focusRow(list[(i + 1) % list.length]);
      else if (e.key === 'ArrowUp') focusRow(list[(i - 1 + list.length) % list.length]);
      else if (e.key === 'Home') focusRow(list[0]);
      else if (e.key === 'End') focusRow(list[list.length - 1]);
      else if ((e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') && row && row._open) {
        const sm = row._open();
        focusRow(sm.querySelector('.menu-item:not(.disabled)'));
      } else if ((e.key === 'Enter' || e.key === ' ') && row) row.click();
      else if (e.key === 'ArrowLeft' && m._parentRow) {
        const pr = m._parentRow;
        m.remove();
        openMenus = openMenus.filter((om) => om.isConnected);
        focusRow(pr);
      } else if (e.key === 'Escape' || e.key === 'Tab') {
        UI.closeMenus();
        handled = e.key === 'Escape';
      } else handled = false;
      if (handled) {
        e.preventDefault();
        e.stopPropagation();
      }
    });
    document.body.appendChild(m);
    const r = m.getBoundingClientRect();
    m.style.left = Math.max(4, Math.min(x, window.innerWidth - r.width - 4)) + 'px';
    m.style.top = Math.max(4, Math.min(y, window.innerHeight - r.height - 4)) + 'px';
    openMenus.push(m);
    if (!parentMenu) focusRow(rows()[0]);
    return m;
  };

  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest || !e.target.closest('.menu')) UI.closeMenus();
  });

  // ------------------------------------------------------------ toasts

  UI.toast = (msg, kind) => {
    if (!msg) return;
    let host = document.getElementById('toasts');
    if (!host) {
      host = UI.el('div', { id: 'toasts', role: 'status', 'aria-live': 'polite' });
      document.body.appendChild(host);
    }
    const t = UI.el('div', { class: 'toast ' + (kind || '') });
    t.textContent = msg;
    host.appendChild(t);
    setTimeout(() => t.classList.add('out'), kind === 'error' ? 4200 : 2200);
    setTimeout(() => t.remove(), kind === 'error' ? 4600 : 2600);
  };

  // ------------------------------------------------------------ tool slider

  /** Step ladder for middle-drag scrubbing, like Houdini's value ladder: coarse at the top, fine at the bottom. */
  UI.LADDER = [0.1, 0.01, 0.001];
  UI.LADDER_START = 1; // starts on the 1% row
  UI.LADDER_PX = 6; // pointer pixels per step
  UI.LADDER_ROW = 22; // row height in px at 100%, matches .tladder-row
  UI.scale = 1; // interface scale (Display › Interface size), mirrors the CSS --s variable

  /** Slider value as a percentage: whole numbers, one decimal when a fine ladder step needs it. */
  UI.fmtPct = (v) => {
    if (v === 0) return '';
    const p = Math.round(v * 1000) / 10;
    return (p > 0 ? '+' : '') + (Number.isInteger(p) ? p : p.toFixed(1)) + '%';
  };

  const ladderLabel = (step) => {
    const p = step * 100;
    return (p >= 1 ? Math.round(p) : p.toFixed(1)) + '%';
  };

  /**
   * Houdini-style tool slider. Drag left/right from wherever you press: half the slider width = 100%.
   * Shift overshoots to ±200%, Ctrl snaps to 12.5% steps, the slider springs back on release.
   * Middle-drag opens a step ladder: move up/down to pick 10%, 1% or 0.1% steps, left/right to scrub.
   */
  UI.slider = (tool, h) => {
    const tip = tool.desc + (tool.altHint ? '\nHold Alt while dragging: ' + tool.altHint + ' (release to revert).' : '') +
      '\n\nDrag left/right · Shift: overshoot · Ctrl: snap 12.5% · Middle-drag: step ladder (up/down picks 10%, 1% or 0.1%) · Right-click: options' +
      '\nKeyboard: Tab to the slider, arrows step 1% (Shift: 10%), Enter applies, Esc cancels';
    const el = UI.el('div', { class: 'tslider', 'data-tool': tool.id, title: tip });
    el.innerHTML = `<div class="tslider-track"><div class="tslider-fill"></div><div class="tslider-mid"></div><div class="tslider-knob"></div><span class="tslider-label"></span><span class="tslider-val"></span></div>`;
    el.querySelector('.tslider-label').textContent = tool.name;
    const track = el.querySelector('.tslider-track');
    // Exposed as a slider so it can be reached and used from the keyboard (WCAG 2.1.1, 4.1.2).
    track.tabIndex = 0;
    track.setAttribute('role', 'slider');
    track.setAttribute('aria-label', tool.name);
    track.setAttribute('aria-valuemin', '-100');
    track.setAttribute('aria-valuemax', '100');
    const fill = el.querySelector('.tslider-fill');
    const knob = el.querySelector('.tslider-knob');
    const val = el.querySelector('.tslider-val');
    if (tool.options.length) {
      const b = UI.el('button', { class: 'tslider-opt', title: 'Options' }, UI.icon('chevron'));
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        h.onOptions(el, b);
      });
      el.appendChild(b);
    }
    const show = (v) => {
      const c = U.clamp(v, -1, 1);
      const pct = 50 + c * 50;
      fill.style.left = Math.min(50, pct) + '%';
      fill.style.width = Math.abs(pct - 50) + '%';
      knob.style.left = pct + '%';
      el.classList.toggle('over', Math.abs(v) > 1);
      val.textContent = UI.fmtPct(v);
      track.setAttribute('aria-valuenow', String(Math.round(U.clamp(v, -1, 1) * 1000) / 10));
      track.setAttribute('aria-valuetext', UI.fmtPct(v) || '0%');
    };
    show(0);
    let drag = null;
    track.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (tool.options.length) h.onOptions(el, track);
    });
    // Ladder overlay (middle-drag). Rows are centred so the starting row sits under the pointer.
    const openLadder = (x, y) => {
      const lad = UI.el('div', { class: 'tladder', 'aria-hidden': 'true' });
      UI.LADDER.forEach((step) => {
        const row = UI.el('div', { class: 'tladder-row' });
        row.innerHTML = '<span class="tladder-step"></span><span class="tladder-val"></span>';
        row.querySelector('.tladder-step').textContent = ladderLabel(step);
        lad.appendChild(row);
      });
      document.body.appendChild(lad);
      const top = y - (UI.LADDER_START + 0.5) * UI.LADDER_ROW * UI.scale;
      lad.style.left = Math.round(Math.min(x + 14, window.innerWidth - lad.offsetWidth - 4)) + 'px';
      lad.style.top = Math.round(top) + 'px';
      return { el: lad, top };
    };
    const showLadder = () => {
      if (!drag.ladder) return;
      Array.prototype.forEach.call(drag.ladder.el.children, (row, i) => {
        const on = i === drag.level;
        row.classList.toggle('on', on);
        row.querySelector('.tladder-val').textContent = on ? UI.fmtPct(drag.v) || '0%' : '';
      });
    };
    // Recompute from the last pointer position and modifier state; fires onChange when either changed.
    const update = (x, mods) => {
      const lim = mods.shiftKey ? 2 : 1;
      let v;
      if (drag.ladder) {
        const level = U.clamp(Math.floor((drag.y - drag.ladder.top) / (UI.LADDER_ROW * UI.scale)), 0, UI.LADDER.length - 1);
        if (level !== drag.level) {
          // Switching rows keeps the value and scrubs on from here with the new step.
          drag.level = level;
          drag.base = drag.raw;
          drag.xRef = x;
        }
        const step = UI.LADDER[drag.level];
        v = U.clamp(drag.base + Math.round((x - drag.xRef) / UI.LADDER_PX) * step, -lim, lim);
        v = Math.round(v / 0.001) * 0.001;
        drag.raw = v;
      } else {
        v = (x - drag.x0) / (drag.w / 2);
        v = U.clamp(v, -lim, lim);
        if (mods.ctrlKey || mods.metaKey) v = Math.round(v * 8) / 8;
      }
      if (tool.id === 'smooth' && mods.altKey) v = -v;
      const alt = !!mods.altKey;
      if (v === drag.v && alt === drag.alt) return;
      drag.v = v;
      drag.alt = alt;
      el.classList.toggle('alt', alt && !!tool.altHint);
      show(v);
      showLadder();
      h.onChange(v, { altKey: alt, shiftKey: !!mods.shiftKey, ctrlKey: !!mods.ctrlKey, ladder: drag.ladder ? UI.LADDER[drag.level] : 0 });
    };
    // Pressing or releasing a modifier without moving the mouse still updates the preview.
    const onModKey = (e) => {
      if (!drag || ['Alt', 'Shift', 'Control', 'Meta'].indexOf(e.key) < 0) return;
      e.preventDefault();
      drag.mods = { altKey: e.altKey, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey };
      update(drag.x, drag.mods);
    };
    // Clicking must not move focus (arrow keys stay with the graph), and middle-click must not
    // start Chromium's autoscroll on the scrolling toolbar. Keyboard users reach the slider with Tab.
    track.addEventListener('mousedown', (e) => e.preventDefault());
    track.addEventListener('auxclick', (e) => e.preventDefault());
    track.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.button !== 1) return;
      e.preventDefault();
      if (drag || kb || h.onStart() === false) return;
      track.setPointerCapture(e.pointerId);
      drag = { x0: e.clientX, x: e.clientX, y: e.clientY, w: track.getBoundingClientRect().width, v: 0, alt: false, mods: {} };
      if (e.button === 1) {
        drag.ladder = openLadder(e.clientX, e.clientY);
        drag.level = UI.LADDER_START;
        drag.base = 0;
        drag.raw = 0;
        drag.xRef = e.clientX;
        el.classList.add('laddering');
        showLadder();
      }
      el.classList.add('active');
      window.addEventListener('keydown', onModKey, true);
      window.addEventListener('keyup', onModKey, true);
    });
    track.addEventListener('pointermove', (e) => {
      if (!drag) return;
      drag.x = e.clientX;
      drag.y = e.clientY;
      drag.mods = { altKey: e.altKey, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey };
      update(e.clientX, e);
    });
    const end = (e, cancel) => {
      if (!drag) return;
      const v = drag.v;
      if (drag.ladder) drag.ladder.el.remove();
      drag = null;
      window.removeEventListener('keydown', onModKey, true);
      window.removeEventListener('keyup', onModKey, true);
      el.classList.remove('active', 'alt', 'laddering');
      try {
        track.releasePointerCapture(e.pointerId);
      } catch (err) {
        /* ignore */
      }
      show(0);
      h.onEnd(v, cancel);
    };
    track.addEventListener('pointerup', (e) => end(e, false));
    track.addEventListener('pointercancel', (e) => end(e, true));
    // Keyboard: arrows step 1% (Shift: 10%), Page Up/Down 10%, Home/End ±100%; Enter or leaving applies, Esc cancels.
    let kb = null;
    const STEP_KEYS = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 };
    const kbEnd = (cancel) => {
      if (!kb) return;
      const v = kb.v;
      kb = null;
      el.classList.remove('active');
      show(0);
      h.onEnd(v, cancel);
    };
    track.addEventListener('keydown', (e) => {
      if (drag) return;
      const k = e.key;
      if (k === 'Enter' || k === 'Escape') {
        if (!kb) return;
        e.preventDefault();
        e.stopPropagation();
        kbEnd(k === 'Escape');
        return;
      }
      if (!(k in STEP_KEYS) && k !== 'Home' && k !== 'End') return;
      e.preventDefault();
      e.stopPropagation();
      if (!kb) {
        if (h.onStart() === false) return;
        kb = { v: 0 };
        el.classList.add('active');
      }
      let v = k === 'Home' ? -1 : k === 'End' ? 1 : kb.v + STEP_KEYS[k] * (e.shiftKey ? 10 : 1) * 0.01;
      v = U.clamp(Math.round(v * 1000) / 1000, -1, 1);
      if (v === kb.v) return;
      kb.v = v;
      show(v);
      h.onChange(v, { altKey: false, shiftKey: false, ctrlKey: false, ladder: 0, keyboard: true });
    });
    track.addEventListener('blur', () => kbEnd(false));
    el.cancel = () => {
      if (drag) end({ pointerId: 0 }, true);
      kbEnd(true);
    };
    return el;
  };

  // ------------------------------------------------------------ option forms

  /** Build an options form for a tool; values live in `opts`, onChange fires after edits. */
  UI.optionsForm = (tool, opts, ctx) => {
    const form = UI.el('div', { class: 'opts' });
    tool.options.forEach((op) => {
      const row = UI.el('label', { class: 'opt-row opt-' + op.type });
      const lab = UI.el('span', { class: 'opt-label', text: op.label });
      let input;
      if (op.type === 'bool') {
        input = UI.el('input', { type: 'checkbox' });
        input.checked = opts[op.key] !== undefined ? !!opts[op.key] : !!op.default;
        input.addEventListener('change', () => {
          opts[op.key] = input.checked;
          ctx.onChange && ctx.onChange();
        });
        row.appendChild(input);
        row.appendChild(lab);
      } else if (op.type === 'select') {
        input = UI.el('select');
        op.options.forEach(([v, l]) => {
          const o = UI.el('option', { value: v, text: l });
          if ((opts[op.key] === undefined ? op.default : opts[op.key]) === v) o.selected = true;
          input.appendChild(o);
        });
        input.addEventListener('change', () => {
          opts[op.key] = input.value;
          ctx.onChange && ctx.onChange();
        });
        row.appendChild(lab);
        row.appendChild(input);
      } else {
        input = UI.el('input', { type: 'number', step: op.step || 1 });
        if (op.min !== undefined) input.min = op.min;
        if (op.max !== undefined) input.max = op.max;
        const cur = opts[op.key] === undefined ? op.default : opts[op.key];
        input.value = cur === null || cur === undefined ? '' : cur;
        if (op.type === 'frame') input.placeholder = 'auto';
        input.addEventListener('change', () => {
          opts[op.key] = input.value === '' ? (op.type === 'frame' ? '' : op.default) : parseFloat(input.value);
          ctx.onChange && ctx.onChange();
        });
        row.appendChild(lab);
        const wrap = UI.el('span', { class: 'opt-input' });
        wrap.appendChild(input);
        if (op.type === 'frame' && ctx.currentFrame) {
          const b = UI.el('button', { class: 'mini', title: 'Use the current frame', type: 'button' }, UI.icon('target'));
          b.addEventListener('click', (e) => {
            e.preventDefault();
            input.value = ctx.currentFrame();
            opts[op.key] = parseFloat(input.value);
            ctx.onChange && ctx.onChange();
          });
          wrap.appendChild(b);
        }
        if (op.type === 'seed') {
          const b = UI.el('button', { class: 'mini', title: 'New random seed', type: 'button' }, UI.icon('dice'));
          b.addEventListener('click', (e) => {
            e.preventDefault();
            input.value = Math.floor(Math.random() * 9999) + 1;
            opts[op.key] = parseFloat(input.value);
            ctx.onChange && ctx.onChange();
          });
          wrap.appendChild(b);
        }
        row.appendChild(wrap);
      }
      form.appendChild(row);
    });
    return form;
  };

  /** Popover anchored to an element. */
  UI.popover = (anchor, content, cls) => {
    UI.closeMenus();
    const m = UI.el('div', { class: 'menu popover ' + (cls || '') });
    m.appendChild(content);
    m.addEventListener('pointerdown', (e) => e.stopPropagation());
    document.body.appendChild(m);
    const r = anchor.getBoundingClientRect();
    const mr = m.getBoundingClientRect();
    m.style.left = Math.max(4, Math.min(r.left, window.innerWidth - mr.width - 4)) + 'px';
    const below = r.bottom + 4;
    m.style.top = (below + mr.height > window.innerHeight ? Math.max(4, r.top - mr.height - 4) : below) + 'px';
    openMenus.push(m);
    return m;
  };

  AT.UI = UI;
})((globalThis.AT = globalThis.AT || {}));
