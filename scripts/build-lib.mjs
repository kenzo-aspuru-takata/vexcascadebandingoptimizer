// Generates lib/cascade-band.mjs from the script inside index.html, so the web app and the
// library always share one copy of the physics engine and optimizer.
//   node scripts/build-lib.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(root, 'index.html'), 'utf8');
const src = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));

const between = (a, b) => {
  const i = src.indexOf(a), j = src.indexOf(b, i);
  if (i < 0 || j < 0) throw new Error(`section not found: ${a}`);
  return src.slice(i, j);
};
// Capture a top-level declaration starting at `start` through the bracket that closes the body.
// `body` is the text that opens the body ('{' for functions, '({' for an arrow returning an object).
const decl = (start, body = '){') => {
  const i = src.indexOf(start);
  if (i < 0) throw new Error(`declaration not found: ${start}`);
  let k = src.indexOf(body, i); if (k < 0) throw new Error(`body not found: ${start}`);
  k += body.length - 1;
  let depth = 0, opened = false, q = null;
  for (; k < src.length; k++) {
    const c = src[k];
    if (q) { if (c === '\\') { k++; continue; } if (c === q) q = null; continue; }
    if (c === "'" || c === '"' || c === '`') { q = c; continue; }
    if (c === '/' && src[k + 1] === '/') { k = src.indexOf('\n', k); continue; }
    if (c === '{' || c === '(') { depth++; opened = true; }
    else if (c === '}' || c === ')') { depth--; if (opened && depth === 0) { k++; break; } }
  }
  while (src[k] === ';' || src[k] === ')') k++;
  return src.slice(i, k) + '\n';
};

const parts = [
  between('/* ===================== UNITS', '/* ===================== STATE'),
  decl('const DEFAULT = () =>', '=> ('),
  'const XS = 41;\n',
  decl('function cost(bands)'),
  decl('function ratioKey(r)'),
  decl('function allowedRatios()'),
  decl('function gauss()'),
  decl('function nnlsBox('),
  decl('function buildLibrary()'),
  decl('function smartPlan(stat)'),
];

const out = `// AUTO-GENERATED from index.html by scripts/build-lib.mjs. Do not edit by hand.
// Cascade lift + rubber band physics engine and optimizer (see README.md).
/* eslint-disable */
let cfg = null;            // the config the engine is currently working on (set by the API below)

${parts.join('\n')}

/* ===================== PUBLIC API ===================== */
function withCfg(c, f) { const prev = cfg; cfg = c; try { return f(); } finally { cfg = prev; } }
function prepare(c) {
  const d = DEFAULT();
  const out = { ...d, ...c, opt: { ...d.opt, ...(c && c.opt) } };
  while (out.mass.length < out.N) out.mass.push(0.8);
  while (out.space.length < out.N) out.space.push(56);
  while (out.opt.gaps.length < out.N) out.opt.gaps.push(true);
  out.bands = (out.bands || []).map(b => ({ ...b }));
  withCfg(out, () => { registerCustomMats(); for (const k of MAT_KEYS) MATS[k].scale = (out.calib && out.calib[k]) || 1; });
  BCACHE = new WeakMap();
  return out;
}
/** A complete default config (3-stage lift, defaults for every setting). Units: inches, pounds. */
export function defaultConfig() { return prepare({}); }
/** Fill in missing settings, register measured materials and calibration. Returns a new config. */
export function makeConfig(partial = {}) { return prepare(partial); }
/** Forces at stage-1 travel x (inches). W = gravity, A = band assist (both N, generalized on x), net = N at the drive string. */
export function evaluate(c, x) { return withCfg(c, () => Engine.at(c, x)); }
/** Force over the full travel, in lbf at the drive string, against top-stage height in inches. */
export function forceCurve(c, n = 81) {
  return withCfg(c, () => Engine.curve(c, n).map(p => ({
    x: p.x, height: p.h, gravityLbf: p.W / LBF / c.drive, assistLbf: p.A / LBF / c.drive, netLbf: p.net / LBF, elements: p.bands,
  })));
}
/** Objective value the optimizer minimizes (lbf), including penalties. */
export function score(c) { return withCfg(c, () => cost(c.bands)); }
/** Full-power raise and lower with the V5 motor model. */
export function simulate(c) { return withCfg(c, () => Engine.simulate(c)); }
/** Tension (N) of one strand of a material at stretch lambda. */
export function tension(c, material, lambda) { return withCfg(c, () => Engine.tension(material, lambda)); }
/**
 * Run the smart optimizer (shape library + bounded least squares + polish). Network elements in c.bands
 * are kept fixed. Returns a new config whose bands are the result, plus its score.
 * onProgress(message, fraction) is called between phases.
 */
export function optimize(c, { onProgress } = {}) {
  const work = prepare({ ...c, bands: c.bands.filter(b => b.route === 'net') });
  return withCfg(work, () => {
    const plan = smartPlan(onProgress || (() => {}));
    for (const ph of plan.phases) ph();
    const st = plan.state();
    if (!st.bands.length && st.sel.length) work.bands = st.nets.concat(st.sel.map((j, i) => ({ ...st.L[j].b, strands: Math.max(1, Math.round(st.selN[i])) })));
    return { config: work, score: cost(work.bands) };
  });
}
export { MATS, MAT_KEYS, NET_PRESETS, Engine, parseNet, serializeNet, netVars, pchip, pchipEval, parseMeasured, RATIOS, CARTS, IN, LBF, LB, G };
`;
writeFileSync(join(root, 'lib', 'cascade-band.mjs'), out);
console.log(`wrote lib/cascade-band.mjs (${(out.length / 1024).toFixed(0)} KB)`);
