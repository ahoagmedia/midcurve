/*
 * Midcurve — bridge to the ExtendScript host.
 * Inside After Effects it uses CEP's window.__adobe_cep__.evalScript. Opened in a normal browser it
 * loads a fake AE DOM (dev/ae-mock.js) plus the real jsx/host.jsx so the panel runs as a demo.
 */
(function (AT) {
  'use strict';

  const cep = window.__adobe_cep__;
  const Bridge = { inCEP: !!cep, ready: false };

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error('Failed to load ' + src));
      document.head.appendChild(s);
    });
  }

  function extensionPath() {
    let p = decodeURI(cep.getSystemPath('extension'));
    p = /^Win/i.test(navigator.platform) ? p.replace('file:///', '') : p.replace('file://', '');
    return p;
  }

  function evalRaw(script) {
    return new Promise((resolve) => cep.evalScript(script, resolve));
  }

  let reloaded = false;

  async function evalCEP(json) {
    const script = 'Midcurve.dispatch(' + JSON.stringify(json).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029') + ')';
    let res = await evalRaw(script);
    if ((res === 'EvalScript error.' || res === 'undefined' || !res) && !reloaded) {
      // The host engine was reset (or ScriptPath failed): load host.jsx again and retry once.
      reloaded = true;
      const file = (extensionPath() + '/jsx/host.jsx').replace(/\\/g, '/');
      await evalRaw('$.evalFile(' + JSON.stringify(file) + ')');
      res = await evalRaw(script);
    }
    return res;
  }

  Bridge.call = async function (cmd, args) {
    const json = JSON.stringify({ cmd, args: args || {} });
    let res;
    if (Bridge.inCEP) res = await evalCEP(json);
    else {
      await new Promise((r) => setTimeout(r, 4));
      res = window.Midcurve.dispatch(json);
    }
    if (!res || res === 'EvalScript error.') throw new Error('After Effects did not answer (' + cmd + ').');
    let data;
    try {
      data = JSON.parse(res);
    } catch (e) {
      throw new Error('Bad reply from host: ' + String(res).slice(0, 200));
    }
    if (!data.ok) throw new Error(data.error || 'Host error');
    return data.data;
  };

  // Display › Theme: 'auto' follows the host skin, 'dark' and 'light' override it.
  const FIXED_SKINS = { dark: { red: 0x23, green: 0x23, blue: 0x23 }, light: { red: 0xd6, green: 0xd6, blue: 0xd6 } };
  let hostSkin = FIXED_SKINS.dark;
  let colorMode = 'auto';

  function applyTheme() {
    try {
      const env = JSON.parse(cep.getHostEnvironment());
      hostSkin = env.appSkinInfo.panelBackgroundColor.color;
    } catch (e) {
      /* keep the last skin */
    }
    applySkin(FIXED_SKINS[colorMode] || hostSkin);
  }

  Bridge.setColorMode = (mode) => {
    colorMode = FIXED_SKINS[mode] ? mode : 'auto';
    applySkin(FIXED_SKINS[colorMode] || hostSkin);
  };

  /** Derive the panel's colours from a host panel background { red, green, blue } (0–255). */
  function applySkin(c) {
    const lum = (0.299 * c.red + 0.587 * c.green + 0.114 * c.blue) / 255;
    const root = document.documentElement;
    const U = AT.U;
    const shade = (d) => `rgb(${Math.round(U.clamp(c.red + d, 0, 255))},${Math.round(U.clamp(c.green + d, 0, 255))},${Math.round(U.clamp(c.blue + d, 0, 255))})`;
    root.style.setProperty('--bg', shade(0));
    root.style.setProperty('--bg-1', shade(-8));
    root.style.setProperty('--bg-2', shade(8));
    root.style.setProperty('--bg-3', shade(16));
    const light = lum > 0.55;
    root.classList.toggle('theme-light', light);
    // Whatever brightness the host skin is set to, keep body text at 7:1 where it can reach it,
    // muted text at 4.5:1 on the lightest panel fill and field borders at 3:1 (WCAG 2.2 AA).
    const rgb = (d) => [c.red, c.green, c.blue].map((v) => U.clamp(v + d, 0, 255));
    const grey = (g) => `rgb(${g},${g},${g})`;
    root.style.setProperty('--text', grey(U.greyFor(light ? 0x22 : 0xd8, [rgb(16), rgb(8), rgb(-8)], 7, !light)));
    root.style.setProperty('--muted', grey(U.greyFor(light ? 0x5e : 0xa0, [rgb(16), rgb(8), rgb(-8)], 4.6, !light)));
    root.style.setProperty('--field-line', grey(U.greyFor(light ? 0x8a : 0x72, [rgb(0), rgb(-8)], 3.1, !light)));
    document.dispatchEvent(new CustomEvent('midcurve:theme', { detail: { light } }));
  }
  Bridge.applySkin = applySkin;

  // Keys the panel wants while focused (Windows virtual-key codes and macOS kVK codes).
  const WIN_KEYS = [18, 65, 67, 70, 71, 72, 73, 75, 76, 78, 83, 84, 86, 88, 89, 90, 46, 8, 9, 13, 27, 36, 37, 38, 39, 40,
    48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 109, 110, 189, 190];
  const MAC_KEYS = [58, 61, 0, 8, 3, 5, 4, 34, 40, 37, 45, 1, 17, 9, 7, 16, 6, 117, 51, 48, 36, 53, 115, 123, 126, 124, 125,
    29, 18, 19, 20, 21, 23, 22, 26, 28, 25, 82, 83, 84, 85, 86, 87, 88, 89, 91, 92, 78, 65, 27, 47];

  function registerKeys() {
    if (!cep.registerKeyEventsInterest) return;
    const mac = /^Mac/i.test(navigator.platform);
    const codes = mac ? MAC_KEYS : WIN_KEYS;
    const combos = [{}, { shiftKey: true }, { altKey: true }, { ctrlKey: true }, { ctrlKey: true, shiftKey: true }, { metaKey: true }, { metaKey: true, shiftKey: true }];
    const list = [];
    codes.forEach((keyCode) => combos.forEach((m) => list.push(Object.assign({ keyCode }, m))));
    try {
      cep.registerKeyEventsInterest(JSON.stringify(list));
    } catch (e) {
      /* older CEP */
    }
  }

  Bridge.init = async function () {
    if (Bridge.inCEP) {
      applyTheme();
      try {
        cep.addEventListener('com.adobe.csxs.events.ThemeColorChanged', applyTheme);
      } catch (e) {
        /* ignore */
      }
      registerKeys();
    } else {
      await loadScript('dev/ae-mock.js');
      await loadScript('jsx/host.jsx');
      const app = window.AEMock.install(window);
      window.AEMock.buildDemo(app);
      document.documentElement.classList.add('demo-mode');
    }
    Bridge.ready = true;
  };

  AT.Bridge = Bridge;
})((globalThis.AT = globalThis.AT || {}));
