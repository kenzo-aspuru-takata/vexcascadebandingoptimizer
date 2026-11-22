// AUTO-GENERATED from index.html by scripts/build-lib.mjs. Do not edit by hand.
// Cascade lift + rubber band physics engine and optimizer (see README.md).
/* eslint-disable */
let cfg = null;            // the config the engine is currently working on (set by the API below)

/* ===================== UNITS ===================== */
const IN = 0.0254, LBF = 4.448222, LB = 0.45359237, G = 9.80665;

/* ===================== MATERIALS =====================
   A   : load-bearing cross-section of one "strand" (mm^2). A VEX band hooked between
         two posts is a loop = 2 strands; the A below already counts both.
   c1,c2 : Mooney-Rivlin constants (2*C10, 2*C01) in MPa, so A*c gives newtons.
   Jm  : Gent limiting-extensibility parameter.
   lmax: recommended max stretch (lambda) for durability.
   These are typical natural rubber/latex values. Use Calibrate for your actual stock. */
const MATS = {
  b32 : {name:'VEX #32 rubber band',   kind:'band', L0:3.0, A:5.04, c1:0.35, c2:0.15, Jm:80, lmax:4.0, scale:1},
  b64 : {name:'VEX #64 rubber band',   kind:'band', L0:3.5, A:10.1, c1:0.35, c2:0.15, Jm:80, lmax:4.0, scale:1},
  b117: {name:'VEX #117B rubber band', kind:'band', L0:7.0, A:5.04, c1:0.35, c2:0.15, Jm:80, lmax:4.0, scale:1},
  t116: {name:'Latex tube 1/16"ID×1/8"OD', kind:'tube', A:5.94, c1:0.42, c2:0.12, Jm:90, lmax:5.0, scale:1},
  t18 : {name:'Latex tube 1/8"ID×1/4"OD',  kind:'tube', A:23.75,c1:0.42, c2:0.12, Jm:90, lmax:5.0, scale:1},
  t316: {name:'Latex tube 3/16"ID×5/16"OD',kind:'tube', A:31.7, c1:0.42, c2:0.12, Jm:90, lmax:5.0, scale:1},
};
let MAT_KEYS = Object.keys(MATS);
const BUILTIN_KEYS = MAT_KEYS.slice();
/* ---- measured materials: force vs length data, monotone cubic (PCHIP) interpolation in stretch λ ---- */
const LEN_UNITS = {cm:1/2.54, mm:1/25.4, in:1}, FORCE_UNITS = {N:1, lbf:LBF, kgf:9.80665};
function pchip(xs, ys){
  const n = xs.length, h = [], d = [], m = new Array(n).fill(0);
  for(let i=0;i<n-1;i++){ h.push(xs[i+1] - xs[i]); d.push((ys[i+1] - ys[i])/h[i]); }
  if(n === 2){ m[0] = m[1] = d[0]; }
  else { for(let i=1;i<n-1;i++){ if(d[i-1]*d[i] <= 0) m[i] = 0; else { const w1 = 2*h[i] + h[i-1], w2 = h[i] + 2*h[i-1]; m[i] = (w1 + w2)/(w1/d[i-1] + w2/d[i]); } }
    m[0] = d[0]; m[n-1] = d[n-2]; }
  return {xs, ys, m, h, last:d[n-2]};
}
function pchipEval(P, x){
  const {xs, ys, m, h} = P, n = xs.length;
  if(x <= xs[0]) return ys[0];
  if(x >= xs[n-1]) return ys[n-1] + P.last*(x - xs[n-1]);   // beyond the data: extend the last measured slope
  let i = 0; while(x > xs[i+1]) i++;
  const t = (x - xs[i])/h[i], t2 = t*t, t3 = t2*t;
  return (2*t3 - 3*t2 + 1)*ys[i] + (t3 - 2*t2 + t)*h[i]*m[i] + (-2*t3 + 3*t2)*ys[i+1] + (t3 - t2)*h[i]*m[i+1];
}
/** parse one measured-material record -> {ok, err, lam[], F[] (N)} */
function parseMeasured(cm){
  const lu = LEN_UNITS[cm.lenUnit] || 1, fu = FORCE_UNITS[cm.forceUnit] || 1, rest = parseFloat(cm.rest)*lu;
  const pts = String(cm.data || '').split('\n').map(l => l.split(/[ ,;\t]+/).filter(Boolean).map(parseFloat)).filter(a => a.length >= 2 && isFinite(a[0]) && isFinite(a[1]));
  if(!(rest > 0)) return {ok:false, err:'needs a rest length'};
  if(pts.length < 2) return {ok:false, err:'needs at least 2 length, force pairs'};
  let D = pts.map(([L, F]) => [L*lu/rest, Math.max(0, F*fu)]).sort((a, b) => a[0] - b[0]).filter(a => a[0] >= 1 - 1e-9);
  if(!D.length || D[0][0] > 1 + 1e-6) D.unshift([1, 0]); else D[0] = [1, 0];
  for(let i=1;i<D.length;i++){ if(D[i][0] - D[i-1][0] < 1e-6){ D.splice(i, 1); i--; } }
  for(let i=1;i<D.length;i++) if(D[i][1] < D[i-1][1]) return {ok:false, err:`force drops between ${(D[i-1][0]*rest/lu).toFixed(2)} and ${(D[i][0]*rest/lu).toFixed(2)} ${cm.lenUnit}; check the data`};
  return {ok:true, lam:D.map(a => a[0]), F:D.map(a => a[1])};
}
function registerCustomMats(){
  for(const k of Object.keys(MATS)) if(!BUILTIN_KEYS.includes(k)) delete MATS[k];
  (cfg.customMats || []).forEach(cm => {
    const r = parseMeasured(cm); cm._err = r.ok ? '' : r.err; if(!r.ok) return;
    const lmaxData = r.lam[r.lam.length - 1];
    MATS[cm.key] = {name:cm.name || 'Measured material', kind:'tube', measured:true, table:pchip(r.lam, r.F), A:1, c1:0, c2:0, Jm:80,
      lmax: cm.lmax > 1 ? +cm.lmax : +lmaxData.toFixed(3), lmaxData, scale:(cfg.calib && cfg.calib[cm.key]) || 1};
    if(cfg.opt && cfg.opt.mats && cfg.opt.mats[cm.key] === undefined) cfg.opt.mats[cm.key] = true;
  });
  MAT_KEYS = Object.keys(MATS);
}
const STRING_MAT = {name:'String (no stretch)', kind:'string', lmax:99, scale:1};
const matOf = k => k === 'string' ? STRING_MAT : MATS[k];
let BCACHE = new WeakMap();
let VIEW = null, HIT = [];
const ED = {on:false, bi:-1, tool:'move', sel:null, path:[], drag:null, mouse:null};
const jmode = b => b.jmode || (b.tied ? 'tied' : 'ring');

/* ===================== STRING / PULLEY NETWORK =====================
   Text format, one item per line ('#' starts a comment):
     point NAME BODY U V      BODY = base | s1..sN (fixed on that stage) | free (solved). U = inches sideways from that
                              stage's left rail (negative = out), V = inches up from that stage's bottom.
                              For a free point U,V are only the starting guess (measured from the base).
     band MAT COUNT REST [+ MAT COUNT REST ...] STRING : P1 P2 P3 ...
                              a stack of bands/tubes side by side (each its own count and rest length, any length),
                              in series with STRING inches of string, along the path. Inner points act as pulleys.
     string LENGTH : P1 P2 ...
   Any number may be written as value[min..max] to let "Tune network" adjust it. */
const NET_PRESETS = {
  ref: `# Reference: plain band, anchor on base -> base top pulley -> stage 1 bottom
point A base 0.5 2
point P base 2 29
point S s1 0.5 1
band t18 3[1..10] 12[4..40] 0[0..30] : A P S`,
  stack: `# Stacked bands: three #64s, two 1/8" tubes cut to 16", and one #117B, all on one string
point A base 0.5 2
point P base 2 29
point S s1 0.5 1
band b64 3 3.5 + t18 2 16[6..40] + b117 1 7 20[0..40] : A P S`,
  pulley2: `# 1:2 movable pulley: band pulls a free pulley M; string from a base-top anchor K
# goes down around M, up over the base top pulley P, down to stage 1. Band moves half as far.
point A base 0.5 1
point M free 1 14
point K base 1 28.5
point P base 2 29
point S s1 0.5 1
band t18 4[1..12] 10[4..40] 0[0..30] : A M
string 44[30..90] : K M P S`,
  ringTension: `# String tensioner: the main band runs anchor A -> free ring J -> top pulley P -> stage 1.
# A string tied to stage 1 (T) runs down under a pulley at the base bottom (B), out to a chassis pulley (R)
# and pulls the ring J, so it tightens the band harder as the lift rises.
point A base 0.5 2
point P base 2 29
point S s1 0.5 1
point J free -5 15
point T s1 -0.5 20[2..29]
point B base -0.5 0.5
point R base -12[-20..-3] 15[0..30]
band t18 3[1..10] 14[4..40] 4[0..40] : A J P S
string 62[20..120] : T B R J`,
  endTension: `# String tensioner on the band's anchor end: the band's lower end E floats, held by a string from
# stage 2 that runs down under a base pulley B. As stage 2 rises it pulls E down, re-stretching the band.
point E free -3 6
point P base 2 29
point S s1 0.5 1
point T s2 -0.5 1
point B base -3[-12..0] 0.5
band t18 3[1..10] 14[4..40] 0[0..30] : E P S
string 12[2..60] : T B E`,
  empty: `# New rig: use the editor above the lift drawing to add points, bands and strings`
};
const NETCACHE = new WeakMap();
const NUMRE = /^(-?\d*\.?\d+)(?:\[(-?\d*\.?\d+)\.\.(-?\d*\.?\d+)\])?$/;
function parseNet(text, N){
  const m = {ok:true, err:'', pts:{}, order:[], free:[], segs:[], header:''};
  const lines = text.split('\n'); const hdr = [];
  for(const l of lines){ if(/^\s*#/.test(l)) hdr.push(l); else if(l.trim()) break; }
  m.header = hdr.join('\n');
  const num = (t, isInt) => { const mm = NUMRE.exec(t); if(!mm) throw new Error(`"${t}" is not a number`);
    let v = parseFloat(mm[1]); if(isInt) v = Math.round(v); return {v, r: mm[2] !== undefined ? [parseFloat(mm[2]), parseFloat(mm[3])] : null}; };
  try{
    lines.forEach((line, li) => {
      const toks = line.split('#')[0].trim().split(/\s+/).filter(Boolean); if(!toks.length) return;
      const kw = toks[0].toLowerCase(), where = ` (line ${li + 1})`;
      if(kw === 'point'){
        if(toks.length < 5) throw new Error('point needs: point NAME BODY U V' + where);
        const name = toks[1], bt = toks[2].toLowerCase(); let body;
        if(bt === 'base') body = 0; else if(bt === 'free') body = -1;
        else if(/^s\d+$/.test(bt)){ body = +bt.slice(1); if(body < 1 || body > N) throw new Error(`no stage ${bt}` + where); }
        else throw new Error(`body must be base, s1..s${N} or free` + where);
        if(m.pts[name]) throw new Error(`point ${name} defined twice` + where);
        const U = num(toks[3]), V = num(toks[4]);
        m.pts[name] = {name, body, u:U.v, v:V.v, ur:U.r, vr:V.r}; m.order.push(name); if(body < 0) m.free.push(name);
      } else if(kw === 'band' || kw === 'string'){
        const ci = toks.indexOf(':'); if(ci < 0) throw new Error('missing " : " before the path' + where);
        const path = toks.slice(ci + 1); if(path.length < 2) throw new Error('path needs at least 2 points' + where);
        let seg;
        if(kw === 'band'){
          const groups = [[]]; for(const t of toks.slice(1, ci)){ if(t === '+') groups.push([]); else groups[groups.length - 1].push(t); }
          let str = {v:0, r:null}; const items = [];
          groups.forEach((g, gi) => {
            if(gi === groups.length - 1 && g.length === 4){ str = num(g[3]); g = g.slice(0, 3); }
            if(g.length !== 3) throw new Error('each band in a stack needs: MATERIAL COUNT REST (then the string length once at the end)' + where);
            if(!MATS[g[0]]) throw new Error(`unknown material ${g[0]} (use ${MAT_KEYS.join(', ')})` + where);
            const S = num(g[1], true), R = num(g[2]);
            items.push({mat:g[0], strands:Math.max(1, S.v), sr:S.r, rest:Math.max(0.1, R.v), rr:R.r});
          });
          seg = {kind:'band', items, str:Math.max(0, str.v), strR:str.r, path};
        } else {
          if(ci !== 2) throw new Error('string needs: string LENGTH : path' + where);
          const L = num(toks[1]); seg = {kind:'string', items:[], str:L.v, strR:L.r, path};
        }
        seg.mat = seg.kind === 'string' ? 'string' : seg.items[0].mat;   // primary material (for colors)
        seg.line = li + 1; m.segs.push(seg);
      } else throw new Error(`unknown keyword "${toks[0]}"` + where);
    });
    for(const sg of m.segs) for(const pn of sg.path) if(!m.pts[pn]) throw new Error(`line ${sg.line}: unknown point ${pn}`);
  }catch(e){ m.ok = false; m.err = e.message; }
  m.z0 = m.free.flatMap(n => [m.pts[n].u, m.pts[n].v]);
  return m;
}
const fmtN = (v, r, isInt) => { const t = isInt ? String(Math.round(v)) : String(+(+v).toFixed(2)); return r ? `${t}[${r[0]}..${r[1]}]` : t; };
function serializeNet(m){
  const L = m.header ? [m.header] : [];
  for(const nm of m.order){ const p = m.pts[nm]; const bt = p.body < 0 ? 'free' : p.body === 0 ? 'base' : 's' + p.body;
    L.push(`point ${nm} ${bt} ${fmtN(p.u, p.ur)} ${fmtN(p.v, p.vr)}`); }
  for(const sg of m.segs){
    if(sg.kind === 'string') L.push(`string ${fmtN(sg.str, sg.strR)} : ${sg.path.join(' ')}`);
    else L.push(`band ${sg.items.map(it => `${it.mat} ${fmtN(it.strands, it.sr, true)} ${fmtN(it.rest, it.rr)}`).join(' + ')} ${fmtN(sg.str, sg.strR)} : ${sg.path.join(' ')}`);
  }
  return L.join('\n');
}
function netModel(b){ let m = NETCACHE.get(b); if(m && m.text === b.net && m.N === cfg.N) return m; m = parseNet(b.net || '', cfg.N); m.text = b.net; m.N = cfg.N; NETCACHE.set(b, m); return m; }
/** editable copy of a network: change it, then call netCommit(b, m) */
function netEdit(b){ return parseNet(b.net || '', cfg.N); }
function netCommit(b, m){ b.net = serializeNet(m); BCACHE = new WeakMap(); }
/** tunable numbers (written value[min..max]) as get/set handles on an editable model */
function netVars(m){
  const v = [];
  for(const nm of m.order){ const p = m.pts[nm]; if(p.ur) v.push({o:p, k:'u', min:p.ur[0], max:p.ur[1]}); if(p.vr) v.push({o:p, k:'v', min:p.vr[0], max:p.vr[1]}); }
  for(const sg of m.segs){ if(sg.strR) v.push({o:sg, k:'str', min:sg.strR[0], max:sg.strR[1]});
    for(const it of sg.items){ if(it.sr) v.push({o:it, k:'strands', min:it.sr[0], max:it.sr[1], int:true}); if(it.rr) v.push({o:it, k:'rest', min:it.rr[0], max:it.rr[1]}); } }
  return v;
}
function solveLin(A, bv){   // Gaussian elimination with partial pivoting
  const n = bv.length, M = A.map((r, i) => [...r, bv[i]]);
  for(let c=0;c<n;c++){ let pr = c; for(let r=c+1;r<n;r++) if(Math.abs(M[r][c]) > Math.abs(M[pr][c])) pr = r;
    if(Math.abs(M[pr][c]) < 1e-12) return null; [M[c], M[pr]] = [M[pr], M[c]];
    for(let r=0;r<n;r++){ if(r === c) continue; const f = M[r][c]/M[c][c]; for(let k=c;k<=n;k++) M[r][k] -= f*M[c][k]; } }
  return M.map((r, i) => r[n]/r[i]);
}
function isPD(A){ const n = A.length, L = A.map(() => new Array(n).fill(0));
  for(let i=0;i<n;i++) for(let j=0;j<=i;j++){ let s2 = (A[i][j] + A[j][i])/2; for(let k=0;k<j;k++) s2 -= L[i][k]*L[j][k];
    if(i === j){ if(s2 <= -1e-6) return false; L[i][i] = Math.sqrt(Math.max(s2, 1e-12)); } else L[i][j] = s2/L[j][j]; }
  return true; }   // continuation cache for side-pull junction positions
const RATIOS = [1/3, 0.5, 1, 2, 3];
function ratioName(r){ return r < 1 ? `1:${Math.round(1/r)} (band on movable pulley, moves ${r<0.4?'⅓':'½'} as far)` : r === 1 ? '1:1 (direct)' : `${r}:1 (block & tackle)`; }
const CARTS = {100:{w:100*2*Math.PI/60, t:2.1}, 200:{w:200*2*Math.PI/60, t:1.05}, 600:{w:600*2*Math.PI/60, t:0.35}};

/* ===================== ENGINE ===================== */
const Engine = {
  /** tension (N) in one strand at stretch lam */
  tension(mk, lam){
    const m = MATS[mk]; if(!(lam > 1)) return 0;
    if(m.table) return m.scale*pchipEval(m.table, lam);
    const I = lam*lam + 2/lam - 3;
    let g = m.Jm/(m.Jm - I); if(!(g > 0) || g > 40) g = 40;
    return m.scale * m.A * (m.c1 + m.c2/lam) * (lam - 1/(lam*lam)) * g;
  },
  K_STR: 300*LBF,   // N per inch of stretch: braided string treated as nearly inextensible
  /** tension in one segment: elastic (strands of material) in series with string of length str */
  segT(mat, strands, rest, str, len){
    if(mat === 'string'){ const d = len - str; return d > 0 ? this.K_STR*d : 0; }
    const el = len - str; if(!(el > rest)) return 0; return strands*this.tension(mat, el/rest);
  },
  invTension(mk, T){ let lo = 1, hi = MATS[mk].table ? MATS[mk].lmax*3 : Math.sqrt(MATS[mk].Jm); if(this.tension(mk, hi) < T) return Infinity;
    for(let i=0;i<50;i++){ const m = (lo + hi)/2; if(this.tension(mk, m) < T) lo = m; else hi = m; } return (lo + hi)/2; },
  /* ---- side-pull bridle: 2D geometry relative to the lower stage of the gap.
     u = inches sideways (negative = out away from the lift), v = inches up from that stage's bottom.
     A: main anchor, P: top pulley, S: attach on the next stage (moves up by x), C: side-band anchor, J: free junction. */
  bridleGeom(c, b, x){ const m = b.cb || 0; return {A:[0, b.ay], P:[0, c.stageH - 1], S:[1.5, 1.75 + x], C:[-b.cd, b.cy + m*(0.75 + x)], m}; },
  bridleF(b, g, J){
    const u = p => { const dx = p[0] - J[0], dy = p[1] - J[1], l = Math.hypot(dx, dy) || 1e-9; return [dx/l, dy/l, l]; };
    const a = u(g.A), p = u(g.P), q = u(g.C), lPS = Math.hypot(g.P[0] - g.S[0], g.P[1] - g.S[1]);
    let Ta, Tp, mainLen; const mode = jmode(b);
    if(mode === 'point'){   // tensioner grabs a point on the main band: both sides of that point are elastic
      const f = b.frac; mainLen = a[2];
      Ta = this.segT(b.mat, b.strands, f*b.L0, 0, a[2]);
      Tp = this.segT(b.mat, b.strands, (1 - f)*b.L0, b.str, p[2] + lPS);
    } else if(mode === 'tied'){ mainLen = a[2]; Ta = this.segT(b.mat, b.strands, b.L0, b.str, a[2]); Tp = this.segT('string', 1, 1, b.str2, p[2] + lPS); }
    else { mainLen = a[2] + p[2] + lPS; Ta = Tp = this.segT(b.mat, b.strands, b.L0, b.str, mainLen); }
    const Tc = this.segT(b.smat, b.sstr, b.sL0, b.sstrL, q[2]);
    return {F:[Ta*a[0] + Tp*p[0] + Tc*q[0], Ta*a[1] + Tp*p[1] + Tc*q[1]], Ta, Tp, Tc, mainLen, sideLen:q[2], lPS, pLen:p[2]};
  },
  /** damped Newton on the junction force balance (falls back to steepest descent when not locally stable) */
  solveJ(b, g, J0){
    let J = J0.slice(), r = this.bridleF(b, g, J), K = [0,0,0,0]; const h = 1e-4;
    for(let it=0; it<60; it++){
      const rx = this.bridleF(b, g, [J[0] + h, J[1]]), ry = this.bridleF(b, g, [J[0], J[1] + h]);
      K = [-(rx.F[0] - r.F[0])/h, -(ry.F[0] - r.F[0])/h, -(rx.F[1] - r.F[1])/h, -(ry.F[1] - r.F[1])/h];
      const n = Math.hypot(r.F[0], r.F[1]);
      if(n < 1e-6*(1 + r.Ta + r.Tc)) break;
      const det = K[0]*K[3] - K[1]*K[2]; let dx, dy;
      if(K[0] > 0 && det > 0){ dx = (K[3]*r.F[0] - K[1]*r.F[1])/det; dy = (-K[2]*r.F[0] + K[0]*r.F[1])/det; }
      else { const sc = 1/(Math.abs(K[0]) + Math.abs(K[3]) + 1e-3); dx = r.F[0]*sc; dy = r.F[1]*sc; }
      const sl = Math.hypot(dx, dy); if(sl > 2){ dx *= 2/sl; dy *= 2/sl; }
      let t = 1, nr = r;
      for(let k=0;k<30;k++){ nr = this.bridleF(b, g, [J[0] + t*dx, J[1] + t*dy]); if(Math.hypot(nr.F[0], nr.F[1]) < n) break; t *= 0.5; }
      J = [J[0] + t*dx, J[1] + t*dy]; r = nr;
    }
    const det = K[0]*K[3] - K[1]*K[2];
    return {J, r, stable: K[0] >= -1e-6 && K[3] >= -1e-6 && det >= -1e-6};
  },
  bridle(c, b, x){
    let st = BCACHE.get(b);
    if(!st){ const g0 = this.bridleGeom(c, b, 0); st = {x:0, J:this.solveJ(b, g0, b.J0 || [-b.cd*0.4, (b.ay + g0.P[1])/2]).J}; }
    let J = st.J; const n = Math.ceil(Math.abs(x - st.x)/1.5);
    for(let i=1;i<n;i++) J = this.solveJ(b, this.bridleGeom(c, b, st.x + (x - st.x)*i/n), J).J;
    const g = this.bridleGeom(c, b, x), sv = this.solveJ(b, g, J); BCACHE.set(b, {x, J:sv.J});
    const r = sv.r, ratio = (g.P[1] - g.S[1])/r.lPS, mode = jmode(b);
    // envelope theorem: generalized force = -dE/dx with the junction held where it is
    const Qside = g.m ? -r.Tc*g.m*(g.C[1] - sv.J[1])/r.sideLen : 0;
    let lam, lamB = NaN;
    if(mode === 'point'){ lam = r.mainLen/(b.frac*b.L0); lamB = (r.pLen + r.lPS - b.str)/((1 - b.frac)*b.L0); }
    else lam = b.mat === 'string' ? NaN : (r.mainLen - b.str)/b.L0;
    return {L0:b.L0, Lb:r.mainLen - (mode === 'point' ? 0 : b.str), lam, lamB,
      lam2:(r.sideLen - b.sstrL)/b.sL0, T:r.Tp, Ta:r.Ta, Tc:r.Tc, Q:r.Tp*ratio + Qside, Qmain:r.Tp*ratio, Qside, ratio, J:sv.J, g, stable:sv.stable};
  },
  rest(b){ const m = MATS[b.mat]; return m.kind === 'band' && !b.custom ? b.chain*m.L0 : b.L0; },   // in
  /** generalized gravity load at coordinate x (stage-1 travel), N */
  weight(c){ let W = 0; for(let k=1;k<=c.N;k++) W += k*c.mass[k-1]; W += c.N*c.payload; return W*LB*G; },
  /** effective inertia for x, kg */
  inertia(c){ let M = 0; for(let k=1;k<=c.N;k++) M += k*k*c.mass[k-1]; M += c.N*c.N*c.payload; return M*LB; },
  /** state of one element at x (in). Returns length (in), lambda, tension (N), generalized force Q (N on x) */
  /** absolute position and vertical speed (per unit x) of a named point */
  netPos(m, name, x, z){ const p = m.pts[name];
    if(p.body < 0){ const i = m.free.indexOf(name); return [z[2*i], z[2*i + 1], 0]; }
    const k = p.body; return [k*(cfg.rail || 2.5) + p.u, k*(0.75 + x) + p.v, k]; },
  netEval(c, m, x, z){
    const F = new Array(z.length).fill(0), segs = []; let Q = 0, Tsum = 0;
    for(const sg of m.segs){
      const P = sg.path.map(n => this.netPos(m, n, x, z));
      let L = 0; const e = [];
      for(let i=0;i<P.length-1;i++){ const dx = P[i+1][0] - P[i][0], dy = P[i+1][1] - P[i][1], d = Math.hypot(dx, dy) || 1e-9; L += d; e.push([dx/d, dy/d]); }
      let T = 0;
      if(sg.kind === 'string') T = this.segT('string', 1, 1, sg.str, L);
      else for(const it of sg.items) T += this.segT(it.mat, it.strands, it.rest, sg.str, L);
      Tsum += T;
      let dLdx = 0;
      for(let i=0;i<e.length;i++){
        dLdx += e[i][1]*(P[i+1][2] - P[i][2]);
        const a = m.free.indexOf(sg.path[i]), bb = m.free.indexOf(sg.path[i+1]);
        if(a >= 0){ F[2*a] += T*e[i][0]; F[2*a+1] += T*e[i][1]; }
        if(bb >= 0){ F[2*bb] -= T*e[i][0]; F[2*bb+1] -= T*e[i][1]; }
      }
      Q -= T*dLdx;
      const lams = sg.items.map(it => (L - sg.str)/it.rest);
      segs.push({L, T, lams, lam: lams.length ? Math.max(...lams) : NaN});
    }
    return {F, Q, segs, Tsum};
  },
  netSolve(c, m, x, z0){
    let z = z0.slice(), r = this.netEval(c, m, x, z), n = z.length, K = null; const h = 1e-4;
    if(!n) return {z, r, stable:true};
    const nrm = v => Math.hypot(...v);
    // Levenberg–Marquardt: solve (K + mu I) d = F, raising mu until the step is downhill
    let mu = 1e-6;
    for(let it=0; it<40; it++){
      K = []; for(let j=0;j<n;j++){ const zz = z.slice(); zz[j] += h; const rr = this.netEval(c, m, x, zz); K.push(rr.F.map((f, i) => -(f - r.F[i])/h)); }
      K = K[0].map((_, i) => K.map(row => row[i]));   // K[i][j] = -dF_i/dz_j
      const fn = nrm(r.F); if(fn < 1e-6*(1 + r.Tsum)) break;
      const kmax = Math.max(1e-3, ...K.map((row, i) => Math.abs(row[i])));
      let ok = false;
      for(let tries=0; tries<14 && !ok; tries++){
        const A = K.map((row, i) => row.map((v, j) => v + (i === j ? mu*kmax : 0)));
        let d = isPD(A) ? solveLin(A, r.F) : null;
        if(d){ let mx = 0; for(let i=0;i<n;i+=2) mx = Math.max(mx, Math.hypot(d[i], d[i+1])); if(mx > 3) d = d.map(v => v*3/mx);
          const nz = z.map((v, i) => v + d[i]), nr = this.netEval(c, m, x, nz);
          if(nrm(nr.F) < fn){ z = nz; r = nr; ok = true; mu = Math.max(1e-7, mu/4); } }
        if(!ok) mu = mu < 1e-4 ? 1e-4 : mu*8;
      }
      if(!ok) break;
    }
    return {z, r, stable: !K || isPD(K)};
  },
  net(c, b, x){
    const m = netModel(b);
    if(!m.ok) return {Q:0, lam:NaN, T:0, stable:true, err:m.err, segs:[], over:-1, m};
    let st = BCACHE.get(b), z;
    if(!st || st.z.length !== m.z0.length){ z = this.netSolve(c, m, 0, m.z0).z; st = {x:0, z}; }
    z = st.z; const n = Math.ceil(Math.abs(x - st.x)/1.5);
    for(let i=1;i<n;i++) z = this.netSolve(c, m, st.x + (x - st.x)*i/n, z).z;
    const sv = this.netSolve(c, m, x, z); BCACHE.set(b, {x, z:sv.z});
    let over = -1e9, lam = NaN, T = 0;
    sv.r.segs.forEach((sr, i) => { const sg = m.segs[i]; T = Math.max(T, sr.T);
      sg.items.forEach((it, j) => { over = Math.max(over, sr.lams[j] - MATS[it.mat].lmax); lam = isFinite(lam) ? Math.max(lam, sr.lams[j]) : sr.lams[j]; }); });
    return {Q:sv.r.Q, lam, T, segs:sv.r.segs, z:sv.z, stable:sv.stable, over, m};
  },
  band(c, b, x){
    if(b.route === 'net') return this.net(c, b, x);
    if(b.route === 'bridle') return this.bridle(c, b, x);
    const L0 = this.rest(b);
    let pay, ratio;                       // pay = band shortening (in), ratio = -dL/dx
    if(b.route === 'cam'){
      const cg = b.cg || 1, rD = c.spoolD/2, th = c.drive*x/rD/cg, thM = c.drive*c.T/rD/cg;
      const r = b.r0 + (b.r1 - b.r0)*th/thM;
      pay = b.r0*th + (b.r1 - b.r0)*th*th/(2*thM);
      ratio = r*c.drive/(rD*cg);
    } else { pay = b.reeve*x; ratio = b.reeve; }
    const Lb = b.lam0*L0 - pay, lam = Lb/L0;
    let T = b.strands*this.tension(b.mat, lam); const lams = [lam];
    for(const it of (b.stack || [])){ const li = Lb/it.L0; lams.push(li); T += it.strands*this.tension(it.mat, li); }   // stacked bands share the stretched length
    return {L0, Lb, lam, lams, T, Q: T*ratio, ratio};
  },
  at(c, x){
    const W = this.weight(c); let A = 0; const bs = [];
    for(const b of c.bands){ if(!b.on){bs.push(null);continue;} const s = this.band(c,b,x); A += s.Q; bs.push(s); }
    return {W, A, net:(W - A)/c.drive, bands:bs};
  },
  curve(c, n=81){
    const out = [];
    for(let i=0;i<n;i++){ const x = c.T*i/(n-1); out.push({x, h:c.N*x, ...this.at(c,x)}); }
    return out;
  },
  /** full power raise then lower. Returns traces and times. */
  simulate(c){
    const M = this.inertia(c), cart = CARTS[c.cart], r = c.spoolD/2*IN, Tm = c.T*IN;
    const fr = c.fric*LBF*c.drive, dt = 0.0005, eff = 0.9;
    const NT = 160, tab = []; for(let i=0;i<=NT;i++) tab.push(this.at(c, c.T*i/NT).A);
    const W = this.weight(c), Aat = xin => { const f = Math.max(0, Math.min(NT, xin/c.T*NT)), i = Math.min(NT - 1, Math.floor(f)); return tab[i] + (tab[i+1] - tab[i])*(f - i); };
    const run = (x0, u) => {
      let x = x0, v = 0, t = 0; const tr = [];
      while(t < 6){
        const st = {W, A:Aat(x/IN)};
        const sdot = c.drive*v, wm = sdot/r*c.gear;
        let tq = cart.t*(u - wm/cart.w); tq = Math.max(-cart.t, Math.min(cart.t, tq));
        const Fs = c.motors*c.gear*tq*eff/r;
        let Q = c.drive*Fs - st.W + st.A;
        if(Math.abs(v) < 1e-4){ if(Math.abs(Q) <= fr){ Q = 0; v = 0; } else Q -= fr*Math.sign(Q); }
        else Q -= fr*Math.sign(v);
        v += Q/M*dt; x += v*dt; t += dt;
        if(x <= 0){ x = 0; if(v < 0) v = 0; }
        if(x >= Tm){ x = Tm; if(v > 0) v = 0; }
        if(tr.length === 0 || t - tr[tr.length-1].t > 0.01) tr.push({t, h:c.N*x/IN});
        if(u > 0 && x >= Tm*0.999) return {tr, time:t, done:true};
        if(u < 0 && x <= Tm*0.001) return {tr, time:t, done:true};
        if(t > 0.4 && Math.abs(v) < 1e-5 && Q === 0) return {tr, time:t, done:false};
      }
      return {tr, time:t, done:false};
    };
    return {up: run(0, 1), down: run(Tm, -1)};
  }
};


const DEFAULT = () => ({
  N:3, stageH:30, T:24, stageW:4, rail:2.5,
  customMats:[{key:'m_latex', name:'Measured latex tubing', lenUnit:'cm', forceUnit:'N', rest:7.6, lmax:0,
    data:'7.6, 0\n10, 3.5\n15, 5.05\n20, 5.15\n25, 7.5\n30, 8.2'}], mass:[1.2,1.0,0.8], payload:2.0, fric:0.6,
  space:[56,56,56], camSpace:40,
  drive:1, spoolD:1.0, motors:2, cart:200, gear:1,
  bands:[
    {route:'gap', gap:0, mat:'b117', strands:4, chain:1, L0:8, lam0:3.6, reeve:1, r0:0.5, r1:0.5, on:true},
    {route:'gap', gap:1, mat:'b64',  strands:3, chain:2, L0:8, lam0:3.5, reeve:1, r0:0.5, r1:0.5, on:true},
  ],
  opt:{gaps:[true,true,true], cam:false, slots:1, mats:{b32:true,b64:true,b117:true,t116:true,t18:true,t316:true},
       method:'smart', maxStrands:10, maxChain:4, ratios:{'0.333':true,'0.5':true,'1':true,'2':false,'3':false}, straight:true, bridle:false, reach:20, jmodes:{ring:true,tied:true,point:true}, moveAnchor:true, target:0, objective:'balanced', partCost:0.03, iters:60000}
});

const XS = 41;

function cost(bands){
  const o = cfg.opt, tmp = {...cfg, bands};
  const W = Engine.weight(cfg);
  let se = 0, mxe = 0, pen = 0; const mx1 = bands.map(() => 0), mx2 = bands.map(() => 0);
  for(let i=0;i<XS;i++){
    const x = cfg.T*i/(XS-1); let A = 0;
    bands.forEach((b, j) => {
      const st = Engine.band(tmp, b, x); A += st.Q;
      if(st.lam > mx1[j]) mx1[j] = st.lam; if(st.lamB > mx1[j]) mx1[j] = st.lamB; if(st.lam2 > mx2[j]) mx2[j] = st.lam2;
      if(b.route === 'net'){ if(st.err) pen += 100; if(!st.stable) pen += 0.2; if(st.over > mx2[j]) mx2[j] = st.over; return; }
      if(b.route === 'bridle'){ if(!st.stable) pen += 0.2; if(st.J[0] > -0.3) pen += 0.2 + (st.J[0] + 0.3); if(st.J[0] < -o.reach) pen += 0.2 + (-o.reach - st.J[0]); }
    });
    const e = (W - A)/cfg.drive/LBF - o.target; se += e*e; mxe = Math.max(mxe, Math.abs(e));
  }
  bands.forEach((b, j) => {
    if(b.route === 'net'){ if(mx2[j] > 0) pen += 20*mx2[j]**2 + 1; return; }
    if(b.route === 'bridle'){
      if(b.mat !== 'string' && mx1[j] > MATS[b.mat].lmax) pen += 20*(mx1[j] - MATS[b.mat].lmax)**2 + 1;
      const sm = MATS[b.smat]; if(mx2[j] > sm.lmax) pen += 20*(mx2[j] - sm.lmax)**2 + 1;
      if(b.cd < 0.5) pen += 1 + (0.5 - b.cd); if(b.cd > o.reach) pen += 1 + (b.cd - o.reach);
      if(b.cy < -2) pen += 1 + (-2 - b.cy); if(b.cy > cfg.stageH + 2) pen += 1 + (b.cy - cfg.stageH - 2);
      pen += o.partCost*((b.mat === 'string' ? 0 : b.strands) + b.sstr);
      return;
    }
    const m = MATS[b.mat], L0 = Engine.rest(b), space = b.route === 'cam' ? cfg.camSpace : cfg.space[b.gap];
    if(b.lam0 > m.lmax) pen += 20*(b.lam0 - m.lmax)**2 + 1;
    for(const it of (b.stack || [])){ const l = b.lam0*L0/it.L0; if(l > MATS[it.mat].lmax) pen += 20*(l - MATS[it.mat].lmax)**2 + 1; }
    if(b.lam0 < 1) pen += 5;
    if(b.lam0*L0 > space + 1e-6) pen += 0.5*(b.lam0*L0 - space) + 1;
    pen += o.partCost*b.strands*(m.kind === 'band' ? b.chain : 1);
  });
  const rms = Math.sqrt(se/XS);
  const base = o.objective === 'rms' ? rms : o.objective === 'max' ? mxe : rms + 0.5*mxe;
  return base + pen;
}

function ratioKey(r){ return r < 1 ? r.toFixed(3).replace(/0+$/,'') : String(r); }

function allowedRatios(){ const a = RATIOS.filter(r => cfg.opt.ratios[ratioKey(r)]); return a.length ? a : [1]; }

function gauss(){ return Math.sqrt(-2*Math.log(Math.random() + 1e-12))*Math.cos(2*Math.PI*Math.random()); }

function nnlsBox(G, h, ub, iters = 300){
  const k = h.length, n = new Array(k).fill(0);
  for(let it=0; it<iters; it++){ let mv = 0;
    for(let i=0;i<k;i++){ let r = h[i]; for(let j=0;j<k;j++) if(j !== i) r -= G[i][j]*n[j];
      const v = Math.min(ub, Math.max(0, G[i][i] > 0 ? r/G[i][i] : 0)); mv = Math.max(mv, Math.abs(v - n[i])); n[i] = v; }
    if(mv < 1e-7) break; }
  return n;
}

function buildLibrary(){
  const o = cfg.opt, allowed = MAT_KEYS.filter(k => o.mats[k]), ratios = allowedRatios(), lib = [];
  const locs = [];
  if(o.straight) for(let g=0; g<cfg.N; g++) if(o.gaps[g]) locs.push({key:'g'+g, route:'gap', gap:g, space:cfg.space[g]});
  if(o.cam) locs.push({key:'cam', route:'cam', gap:0, space:cfg.camSpace});
  const camGrid = []; for(const r0 of [0.25,0.4,0.6,0.9,1.3]) for(const gr of [1,1.5,2.2,3]) for(const cg of [1,2,3,4]) camGrid.push({r0, r1:Math.min(2, r0*gr), cg});
  const xs = []; for(let i=0;i<XS;i++) xs.push(cfg.T*i/(XS-1));
  const seen = new Set();
  const add = (loc, b) => { const tmp = {...cfg, bands:[b]}; const c = xs.map(x => Engine.band(tmp, b, x).Q/LBF/cfg.drive);
    if(!(c[0] > 1e-4)) return; const key = loc.key + c.map(v => v.toFixed(4)).join(','); if(seen.has(key)) return; seen.add(key);
    lib.push({loc:loc.key, b, c, cc:c.reduce((a, v) => a + v*v, 0)}); };
  for(const loc of locs) for(const mk of allowed){
    const m = MATS[mk], lams = []; for(let l=1.5; l<=m.lmax + 1e-9; l += 0.25) lams.push(+l.toFixed(2));
    const geos = loc.route === 'cam' ? camGrid : ratios.map(r => ({reeve:r}));
    for(const geo of geos) for(const lam of lams){
      const base = {route:loc.route, gap:loc.gap, mat:mk, strands:1, chain:1, reeve:1, r0:0.5, r1:0.5, cg:1, on:true, lam0:lam, ...geo};
      if(m.kind === 'tube'){ for(const u of [0.35,0.5,0.65,0.8,1]){ const L0 = u*loc.space/lam; if(L0 >= 1.5) add(loc, {...base, L0:+L0.toFixed(2)}); } }
      else for(let ch=1; ch<=o.maxChain; ch++){ if(lam*ch*m.L0 <= loc.space) add(loc, {...base, chain:ch, L0:8}); }
    }
  }
  return {lib, locs};
}

function smartPlan(stat){
  const o = cfg.opt;
  const nets = cfg.bands.filter(b => b.route === 'net');
  if(!MAT_KEYS.some(k => o.mats[k])) throw new Error('Pick at least one material.');
  const xs = []; for(let i=0;i<XS;i++) xs.push(cfg.T*i/(XS-1));
  // pull still needed from the new elements at each height (lbf at the drive string)
  const fixedTmp = {...cfg, bands:nets.filter(b => b.on)};
  const t = xs.map(x => (Engine.weight(cfg) - Engine.at(fixedTmp, x).A)/cfg.drive/LBF - o.target);
  const tt = t.reduce((a, v) => a + v*v, 0);
  let L, locs, sel = [], selN = [], pool = new Set(); const alts = new Map();   // key -> {idx, n, rms}
  const note = (idx, r) => { const key = idx.slice().sort((a, b) => a - b).join(','); if(!alts.has(key)) alts.set(key, {idx:idx.slice(), n:r.n, rms:r.rms}); };
  const dot = (a, b) => { let s2 = 0; for(let i=0;i<a.length;i++) s2 += a[i]*b[i]; return s2; };
  const fit = idx => { const G = idx.map(i => idx.map(j => i === j ? L[i].cc : dot(L[i].c, L[j].c))), h = idx.map(i => dot(L[i].c, t));
    const n = nnlsBox(G, h, o.maxStrands); let e = tt; for(let i=0;i<idx.length;i++){ e -= 2*n[i]*h[i]; for(let j=0;j<idx.length;j++) e += n[i]*n[j]*G[i][j]; }
    return {n, rms:Math.sqrt(Math.max(0, e)/XS)}; };
  const locCount = (idx, key) => idx.filter(i => L[i].loc === key).length;
  const phases = [];
  // 1. library
  phases.push(() => { ({lib:L, locs} = buildLibrary()); stat(`library: ${L.length.toLocaleString()} element shapes`, 0.1); if(!L.length) throw new Error('No element shapes fit: allow more locations, materials or ratios.'); });
  // 2. greedy forward selection
  const kMax = () => locs.length*o.slots;
  let curRms = Math.sqrt(tt/XS);
  const greedyStep = () => {
    if(sel.length >= kMax()) return false;
    let best = null; const scored = [];
    for(let j=0;j<L.length;j++){ if(sel.includes(j) || locCount(sel, L[j].loc) >= o.slots) continue;
      const r = fit(sel.concat([j])); scored.push([r.rms, j]); if(!best || r.rms < best.rms) best = {...r, j}; }
    scored.sort((a, b) => a[0] - b[0]); scored.slice(0, 150).forEach(([, j]) => pool.add(j));
    if(!sel.length) phases.singles = scored.slice(0, 20).map(([, j]) => j);
    if(!best || curRms - best.rms < 0.005) return false;
    sel.push(best.j); selN = best.n; curRms = best.rms; return true;
  };
  for(let k=0;k<8;k++) phases.push(() => { if(phases.done) return; if(!greedyStep()) phases.done = true; stat(`choosing elements · ${sel.length} picked · RMS ${curRms.toFixed(3)} lbf`, 0.15 + 0.06*k); });
  // 3. swap refinement over the pool of strong candidates
  for(let pass=0; pass<3; pass++) phases.push(() => {
    let improved = true, rounds = 0;
    while(improved && rounds++ < 4){ improved = false;
      for(let a=0; a<sel.length; a++){ const rest = sel.filter((_, i) => i !== a);
        let best = null; for(const j of pool){ if(sel.includes(j) || locCount(rest, L[j].loc) >= o.slots) continue;
          const r = fit(rest.concat([j])); if(r.rms < curRms + 0.3) note(rest.concat([j]), r); if(r.rms < curRms - 1e-6 && (!best || r.rms < best.rms)) best = {...r, j, a}; }
        if(best){ sel = rest.concat([best.j]); selN = best.n; curRms = best.rms; improved = true; } }
      // also try dropping elements that do little
      for(let a=sel.length-1; a>=0 && sel.length > 1; a--){ const rest = sel.filter((_, i) => i !== a), r = fit(rest); if(r.rms <= curRms + 0.002){ sel = rest; selN = r.n; curRms = r.rms; improved = true; } }
    }
    stat(`refining · RMS ${curRms.toFixed(3)} lbf`, 0.7 + 0.05*pass);
  });
  // 4. whole-number counts + polish on the real objective, from the best few candidate sets
  let bands = [], bc = Infinity;
  const total = bs => cost(nets.concat(bs));
  const spaceOf = b => b.route === 'cam' ? cfg.camSpace : cfg.space[b.gap];
  // tubes are tuned as (preload, fraction of the allowed run used) so the run-length limit is a simple box
  const setU = (b, u) => { b.L0 = Math.max(1.5, Math.min(1, u)*spaceOf(b)/b.lam0); };
  const getU = b => b.lam0*b.L0/spaceOf(b);
  const polish = start => {
    let bs = start.map(b => ({...b})), c = total(bs);
    let improved = true;   // whole-number counts first
    while(improved){ improved = false;
      for(let i=0;i<bs.length;i++) for(const d of [1, -1]){ const nb = bs.map(b => ({...b})); nb[i].strands += d; if(nb[i].strands > o.maxStrands) continue;
        const cand = nb[i].strands < 1 ? nb.filter((_, q) => q !== i) : nb; const c2 = total(cand); if(c2 < c - 1e-9){ bs = cand; c = c2; improved = true; break; } } }
    for(let pass=0; pass<80; pass++){
      let imp = false; const h = 0.08*Math.pow(0.9, pass);
      for(let i=0;i<bs.length;i++){
        const tube = MATS[bs[i].mat].kind === 'tube';
        const keys = ['lam0'].concat(tube ? ['u'] : []).concat(bs[i].route === 'cam' ? ['r0','r1'] : []);
        for(const kk of keys) for(const sg of [1, -1]){
          const nb = bs.map(b => ({...b})), b = nb[i], u = tube ? getU(b) : 0;
          if(kk === 'lam0'){ b.lam0 = Math.min(MATS[b.mat].lmax, Math.max(1.05, b.lam0*(1 + sg*h)));
            if(tube) setU(b, u); else b.lam0 = Math.min(b.lam0, spaceOf(b)/Engine.rest(b)); }
          else if(kk === 'u') setU(b, u*(1 + sg*h));
          else b[kk] = Math.min(2, Math.max(0.25, b[kk]*(1 + sg*h)));
          const c2 = total(nb); if(c2 < c - 1e-9){ bs = nb; c = c2; imp = true; } }
        for(const d of [1, -1]){ const nb = bs.map(b => ({...b})); nb[i].strands += d; if(nb[i].strands < 1 || nb[i].strands > o.maxStrands) continue;
          // when a band is added/removed, rescale preload so the total pull stays about the same
          const f = (nb[i].strands - d)/nb[i].strands; if(f !== 1){ const tb = MATS[nb[i].mat].kind === 'tube', uu = tb ? getU(nb[i]) : 0; nb[i].lam0 = Math.min(MATS[nb[i].mat].lmax, Math.max(1.05, 1 + (nb[i].lam0 - 1)*f)); if(tb) setU(nb[i], uu); }
          const c2 = total(nb); if(c2 < c - 1e-9){ bs = nb; c = c2; imp = true; } }
      }
      if(!imp && h < 0.002) break;
    }
    return {bs, c};
  };
  // diversity: grow each of the 20 best single elements greedily from the pool
  phases.push(() => {
    for(const j0 of (phases.singles || [])){
      let set = [j0], r = fit(set); note(set, r);
      while(set.length < kMax()){ let best = null;
        for(const j of pool){ if(set.includes(j) || locCount(set, L[j].loc) >= o.slots) continue; const r2 = fit(set.concat([j])); if(!best || r2.rms < best.rms) best = {...r2, j}; }
        if(!best || r.rms - best.rms < 0.005) break; set = set.concat([best.j]); r = best; note(set, r); }
    }
    stat('exploring alternatives…', 0.82);
  });
  phases.push(() => {
    note(sel, {n:selN, rms:curRms});
    const starts = [...alts.values()].sort((a, b) => a.rms - b.rms).slice(0, 14);
    phases.starts = starts; phases.si = 0; stat(`polishing ${starts.length} candidate sets…`, 0.85);
  });
  for(let q=0;q<14;q++) phases.push(() => {
    const st = phases.starts[q]; if(!st) return;
    const start = st.idx.map((j, i) => ({...L[j].b, strands:Math.max(1, Math.round(st.n[i]))})).filter((b, i) => st.n[i] >= 0.5);
    if(!start.length) return;
    const r = polish(start); if(r.c < bc){ bc = r.c; bands = r.bs; }
    stat(`polishing candidate ${q+1}/${phases.starts.length} · best cost ${bc.toFixed(3)}`, 0.85 + 0.01*q);
  });
  phases.push(() => {
    bands.forEach(b => { b.lam0 = +b.lam0.toFixed(3); b.L0 = +b.L0.toFixed(2); b.r0 = +(+b.r0).toFixed(3); b.r1 = +(+b.r1).toFixed(3); });
    cfg.bands = nets.concat(bands); bc = cost(cfg.bands);
  });
  return {phases, state: () => ({bands, bc, sel, selN, L, nets, o})};
}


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
