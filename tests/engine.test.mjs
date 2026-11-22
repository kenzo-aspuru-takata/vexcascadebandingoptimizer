// Run with: npm test   (builds lib/ from index.html first)
import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../lib/cascade-band.mjs';

const netConfig = (text) => L.makeConfig({
  bands: [{ route: 'net', gap: 0, mat: 'string', strands: 1, chain: 1, L0: 1, lam0: 1, reeve: 1, r0: 0.5, r1: 0.5, on: true, net: text }],
});

// Stored elastic energy of a network at stage-1 travel x, integrated independently of the engine's force code.
function networkEnergy(c, x) {
  const st = L.evaluate(c, x).bands[0], m = st.m;
  const itemE = (it, str, len) => {
    const el = len - str; if (!(el > it.rest)) return 0;
    let E = 0; const N = 400, h = (el - it.rest) / N;
    for (let i = 0; i < N; i++) E += it.strands * L.tension(c, it.mat, (it.rest + (i + 0.5) * h) / it.rest) * h;
    return E;
  };
  return st.segs.reduce((sum, sr, k) => {
    const sg = m.segs[k];
    if (sg.kind === 'string') return sum + (sr.L > sg.str ? 0.5 * L.Engine.K_STR * (sr.L - sg.str) ** 2 : 0);
    return sum + sg.items.reduce((a, it) => a + itemE(it, sg.str, sr.L), 0);
  }, 0);
}

test('gravity load follows cascade kinematics: W = g * sum(k * m_k), payload on the top stage', () => {
  const c = L.makeConfig({ N: 3, mass: [1, 1, 1], payload: 0, bands: [] });
  const W = L.evaluate(c, 0).W;
  assert.ok(Math.abs(W - 6 * L.LB * L.G) < 1e-9);
});

for (const key of ['ref', 'stack', 'pulley2', 'ringTension']) {
  test(`network "${key}": pull on the lift equals -dE/dx (virtual work)`, () => {
    const c = netConfig(L.NET_PRESETS[key]);
    for (const x of [3, 12, 21]) {
      const Q = L.evaluate(c, x).bands[0].Q, h = 0.05;
      const fd = -(networkEnergy(c, x + h) - networkEnergy(c, x - h)) / (2 * h);
      assert.ok(Math.abs(Q - fd) <= 0.01 * Math.max(1, Math.abs(Q)), `x=${x}: engine ${Q.toFixed(3)} N vs energy ${fd.toFixed(3)} N`);
    }
  });
}

test('assist never increases with height (convexity of band networks under pure translation)', () => {
  for (const key of ['ref', 'stack', 'pulley2', 'ringTension']) {
    const curve = L.forceCurve(netConfig(L.NET_PRESETS[key]), 61).filter(p => p.elements[0].stable);
    for (let i = 1; i < curve.length; i++)
      assert.ok(curve[i].assistLbf <= curve[i - 1].assistLbf + 1e-3, `${key}: assist rose at ${curve[i].height.toFixed(1)} in`);
  }
});

test('network text round-trips through parse/serialize', () => {
  for (const [key, text] of Object.entries(L.NET_PRESETS)) {
    if (key === 'empty') continue;
    const again = L.serializeNet(L.parseNet(text, 3));
    assert.equal(L.serializeNet(L.parseNet(again, 3)), again, key);
  }
});

test('measured material passes through its data points', () => {
  const c = L.defaultConfig();
  const data = [[7.6, 0], [10, 3.5], [15, 5.05], [20, 5.15], [25, 7.5], [30, 8.2]];
  for (const [len, F] of data) assert.ok(Math.abs(L.tension(c, 'm_latex', len / 7.6) - F) < 1e-6, `${len} cm`);
  // monotone between points (no interpolation wiggles)
  let prev = 0;
  for (let lam = 1; lam <= 3.95; lam += 0.01) { const F = L.tension(c, 'm_latex', lam); assert.ok(F >= prev - 1e-9); prev = F; }
});

test('optimizer is deterministic and beats the default setup', () => {
  const c = L.defaultConfig();
  const a = L.optimize(c), b = L.optimize(c);
  assert.equal(a.score, b.score);
  assert.ok(a.score < L.score(c), `optimized ${a.score} vs default ${L.score(c)}`);
  const swing = (cc) => { const f = L.forceCurve(cc, 41).map(p => p.netLbf); return Math.max(...f) - Math.min(...f); };
  assert.ok(swing(a.config) < swing(c));
});
