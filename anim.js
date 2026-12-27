'use strict';
// 운동 동작 모형. 시작 자세(a)와 끝 자세(b) 사이를 오가며 그린다.
// 각도: 0=오른쪽, 90=아래, 180=왼쪽, -90=위. 옆모습은 오른쪽을 보고 있다.
// hip 엉덩이 위치, t 몸통 각도, F 발 위치 / L [허벅지, 정강이] 각도, H 손 위치 / A [윗팔, 아래팔] 각도, 2가 붙으면 반대쪽
const LEN = { torso: 46, thigh: 34, shin: 34, ua: 24, fa: 22 };
const pt = (p, a, l) => [p[0] + Math.cos(a * Math.PI / 180) * l, p[1] + Math.sin(a * Math.PI / 180) * l];
const mix = (a, b, u) => Array.isArray(a) ? a.map((v, i) => mix(v, b[i], u)) : a + (b - a) * u;
function ik(p, q, a, b, s) {
  const dx = q[0] - p[0], dy = q[1] - p[1], D = Math.hypot(dx, dy) || 0.01, ux = dx / D, uy = dy / D;
  const d = Math.max(Math.abs(a - b) + 0.5, Math.min(D, a + b - 0.05)), x = (a * a - b * b + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a * a - x * x)) * s;
  return [[p[0] + ux * x - uy * h, p[1] + uy * x + ux * h], [p[0] + ux * d, p[1] + uy * d]];
}

/* 그리기 도구 */
const f1 = n => n.toFixed(1);
const ln = (p, q, c, w) => `<line class="${c}" x1="${f1(p[0])}" y1="${f1(p[1])}" x2="${f1(q[0])}" y2="${f1(q[1])}" stroke-width="${w}"/>`;
const ci = (p, r, c) => `<circle class="${c}" cx="${f1(p[0])}" cy="${f1(p[1])}" r="${r}"/>`;
const box = (x, y, w, h, c = 'mc') => `<rect class="${c}" x="${x}" y="${y}" width="${w}" height="${h}" rx="3"/>`;
const post = (x, y = 10) => box(x, y, 6, 146 - y);
const cable = (p, q) => ln(p, q, 'cb', 1.5);
const plate = (p, r) => ci(p, r, 'pl') + ci(p, 3, 'wt');
const db = p => `<g transform="translate(${f1(p[0])} ${f1(p[1])})"><rect class="wt" x="-9" y="-5" width="5" height="10" rx="1.5"/><rect class="wt" x="4" y="-5" width="5" height="10" rx="1.5"/><rect class="wt" x="-5" y="-1.5" width="10" height="3"/></g>`;
const seat = (x, y, w = 34) => box(x, y, w, 6) + box(x + w / 2 - 3, y + 6, 6, 140 - y);
const slab = (p, a, l, off) => { const q = pt(p, a, l), n = [-Math.sin(a * Math.PI / 180) * off, Math.cos(a * Math.PI / 180) * off]; return ln([p[0] + n[0], p[1] + n[1]], [q[0] + n[0], q[1] + n[1]], 'ms', 7); };
const bench = () => box(34, 108, 82, 7) + box(44, 115, 5, 31) + box(102, 115, 5, 31);
const stack = (x, u) => box(x, 40, 18, 106, 'mf') + box(x + 2, 116 - u * 26, 14, 28, 'pw');
function strip(p, q, side, a, b, off) {
  const d = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, n = [-(q[1] - p[1]) / d * off * side, (q[0] - p[0]) / d * off * side];
  return ln([p[0] + (q[0] - p[0]) * a + n[0], p[1] + (q[1] - p[1]) * a + n[1]], [p[0] + (q[0] - p[0]) * b + n[0], p[1] + (q[1] - p[1]) * b + n[1]], 'hl', 5.5);
}

function sideView(s, u, m) {
  const g = k => s.b && k in s.b ? mix(s.a[k], s.b[k], u) : s.a[k];
  const has = x => m.includes(x), hip = g('hip'), t = g('t'), sho = pt(hip, t, LEN.torso), hd = g('hd');
  const head = pt(sho, hd === undefined ? t : hd, 16);
  const leg = n => {
    const F = g('F' + n), L = g('L' + n); let k, a;
    if (F) [k, a] = ik(hip, F, LEN.thigh, LEN.shin, -1); else if (L) { k = pt(hip, L[0], LEN.thigh); a = pt(k, L[1], LEN.shin); } else return null;
    const ft = g('ft' + n); return { k, a, toe: pt(a, ft === undefined ? 0 : ft, 10) };
  };
  const arm = n => {
    const H = g('H' + n), A = g('A' + n), Hs = n ? null : g('Hs');
    if (A) { const e = pt(sho, A[0], LEN.ua); return { e, h: pt(e, A[1], LEN.fa) }; }
    const q = H || (Hs && [sho[0] + Hs[0], sho[1] + Hs[1]]); if (!q) return null;
    const [e, h] = ik(sho, q, LEN.ua, LEN.fa, s.e || 1); return { e, h };
  };
  const l1 = leg(''), l2 = leg('2'), a1 = arm(''), a2 = arm('2');
  const dl = (l, c) => l ? ln(hip, l.k, c, 13) + ln(l.k, l.a, c, 10) + ln(l.a, l.toe, c, 7) : '';
  const da = (a, c) => a ? ln(sho, a.e, c, 9) + ln(a.e, a.h, c, 7.5) + ci(a.h, 4.5, c + ' dot') : '';
  const j = { hip, sho, l: l1, l2, h: a1 && a1.h, h2: a2 && a2.h, u, t }, n = [-Math.sin(t * Math.PI / 180), Math.cos(t * Math.PI / 180)];
  let o = (s.pre ? s.pre(j) : '') + dl(l2, 'fr') + da(a2, 'fr') + ln(hip, sho, 'nr', 17) + ln(sho, head, 'nr', 7) + ci(head, 9, 'nr dot');
  if (has('chest')) o += strip(hip, sho, 1, .62, .95, 6);
  if (has('abs') || has('obliques')) o += strip(hip, sho, 1, .12, .6, 6);
  if (has('lats')) o += strip(hip, sho, -1, .35, .8, 6);
  if (has('traps')) o += strip(hip, sho, -1, .72, 1, 6);
  if (has('lowback')) o += strip(hip, sho, -1, .08, .38, 6);
  o += dl(l1, 'nr');
  if (has('glutes')) o += ci([hip[0] - n[0] * 4, hip[1] - n[1] * 4], 6, 'hl dot');
  if (l1 && has('quads')) o += strip(hip, l1.k, -1, .2, .85, 4);
  if (l1 && has('hams')) o += strip(hip, l1.k, 1, .25, .88, 4);
  o += da(a1, 'nr');
  if (a1 && has('triceps')) o += strip(sho, a1.e, 1, .2, .9, 2.5);
  if (a1 && has('biceps')) o += strip(sho, a1.e, -1, .2, .9, 2.5);
  if (['fdelt', 'sdelt', 'rdelt'].some(has)) o += ci(sho, 5, 'hl dot');
  return o + (s.post ? s.post(j) : '');
}

function frontView(s, u, m) {
  const g = k => s.b && k in s.b ? mix(s.a[k], s.b[k], u) : s.a[k], has = x => m.includes(x);
  const arm = (sd, A) => { const S = [100 + sd * 18, 48], k = A[2] === undefined ? 1 : A[2], v = a => sd > 0 ? a : 180 - a, e = pt(S, v(A[0]), LEN.ua * k); return { S, e, h: pt(e, v(A[1]), LEN.fa * k), sd }; };
  const R = arm(1, g('A')), L = arm(-1, g('A2') || g('A')), j = { r: R.h, l: L.h, u };
  const leg = sd => s.sit ? ln([100 + sd * 8, 94], [100 + sd * 17, 106], 'nr', 14) + ln([100 + sd * 17, 106], [100 + sd * 17, 140], 'nr', 10) : ln([100 + sd * 8, 94], [100 + sd * 11, 142], 'nr', 12);
  let o = (s.pre ? s.pre(j) : '') + leg(1) + leg(-1) + `<path class="nr body" d="M80 44 Q100 38 120 44 L113 72 L115 96 L85 96 L87 72Z"/>` + ln([100, 42], [100, 28], 'nr', 8) + ci([100, 22], 10, 'nr dot');
  if (has('chest')) o += '<ellipse class="hl dot" cx="91" cy="57" rx="8" ry="6"/><ellipse class="hl dot" cx="109" cy="57" rx="8" ry="6"/>';
  if (has('traps')) o += '<ellipse class="hl dot" cx="100" cy="52" rx="13" ry="7"/>';
  for (const a of [L, R]) {
    o += ln(a.S, a.e, 'nr', 9) + ln(a.e, a.h, 'nr', 7.5) + ci(a.h, 4.5, 'nr dot');
    if (['fdelt', 'sdelt', 'rdelt'].some(has) && !(s.one && a.sd < 0)) o += ci(a.S, 6, 'hl dot');
  }
  return o + (s.post ? s.post(j) : '');
}

/* 동작 정의 */
const STAND = [95, 142];
const SIT = { pre: j => seat(66, 118) + ln([66, 116], [62, 56], 'ms', 7) };
const legSeat = j => box(58, 105, 48, 7) + box(76, 112, 6, 34) + ln([68, 104], [58, 48], 'ms', 7);
const POSE = {
  squat: { a: { hip: [93, 75], t: -88, F: STAND, Hs: [5, 8] }, b: { hip: [72, 111], t: -58 }, post: j => plate([j.sho[0] - 5, j.sho[1] - 1], 15) },
  smith: { a: { hip: [92, 75], t: -90, F: [100, 142], Hs: [5, 8] }, b: { hip: [78, 111], t: -72 }, pre: () => post(84, 4), post: j => plate([87, j.sho[1] - 1], 13) },
  goblet: { a: { hip: [93, 75], t: -90, F: STAND, Hs: [16, 12] }, b: { hip: [74, 112], t: -68 }, post: j => db(j.h) },
  split: { a: { hip: [93, 81], t: -90, F: [123, 142], F2: [47, 132], ft2: 60, Hs: [2, 44] }, b: { hip: [90, 106], t: -88, F2: [47, 134] } },
  deadlift: { a: { hip: [70, 103], t: -38, F: STAND, H: [103, 121] }, b: { hip: [93, 75], t: -90, H: [100, 74] }, post: j => plate(j.h, 22) },
  dbrdl: { a: { hip: [93, 75], t: -90, F: STAND, H: [101, 74] }, b: { hip: [76, 80], t: -20, H: [110, 108] }, post: j => db(j.h) },
  pullthrough: { a: { hip: [76, 81], t: -18, F: STAND, H: [88, 100] }, b: { hip: [93, 75], t: -90, H: [98, 74] }, pre: j => stack(8, j.u) + cable([26, 132], j.h) },
  legpress: { a: { hip: [62, 114], t: -145, F: [91, 89], ft: -128, H: [68, 122] }, b: { F: [111, 72] }, pre: j => ln([46, 126], [82, 126], 'ms', 7) + ln([56, 122], [18, 95], 'ms', 7) + ln([88, 128], [168, 60], 'mf2', 6), post: j => ln(pt(j.l.a, -128, 20), pt(j.l.a, 52, 12), 'ms', 7) + plate(pt(j.l.a, -40, 18), 13) },
  legext: { a: { hip: [76, 97], t: -100, L: [2, 92], H: [82, 106], ft: 0 }, b: { L: [2, 8], ft: -75 }, pre: j => legSeat() + stack(26, j.u), post: j => ln([110, 104], pt(j.l.a, 0, 0), 'mf2', 3) + ci(pt(j.l.a, -70, 8), 6, 'pw') },
  legcurl: { a: { hip: [76, 97], t: -100, L: [2, 8], H: [82, 106], ft: -75 }, b: { L: [2, 98], ft: 5 }, pre: j => legSeat() + stack(26, j.u), post: j => ln([110, 104], j.l.a, 'mf2', 3) + ci(pt(j.l.a, 98 + 82 * j.u, 9), 6, 'pw') + box(92, 84, 16, 6) },
  bridge: { a: { hip: [96, 137], t: 180, hd: 180, F: [128, 142], A: [6, 0] }, b: { hip: [92, 117], t: 155 } },
  sbridge: { a: { hip: [96, 137], t: 180, hd: 180, F: [126, 142], A: [6, 0], L2: [-20, -20], ft2: -90 }, b: { hip: [92, 117], t: 155, L2: [-28, -28] } },
  chest: { a: { hip: [72, 112], t: -92, F: [106, 142], H: [86, 74] }, b: { H: [115, 70] }, pre: j => SIT.pre() + stack(20, j.u) + ln([70, 14], [j.h[0], j.h[1]], 'mf2', 4), post: j => ln([j.h[0], j.h[1] - 9], [j.h[0], j.h[1] + 9], 'wtl', 4) },
  incline: { a: { hip: [80, 112], t: -118, F: [114, 142], H: [76, 62] }, b: { H: [92, 40] }, pre: j => seat(70, 118) + slab([80, 112], -118, 62, -12) + stack(12, j.u) + ln([44, 20], j.h, 'mf2', 4), post: j => ln(pt(j.h, 40, 9), pt(j.h, 220, 9), 'wtl', 4) },
  bench: { a: { hip: [100, 99], t: 180, F: [126, 142], H: [60, 82] }, b: { H: [55, 54] }, pre: bench, post: j => plate(j.h, 14) },
  dbpress: { a: { hip: [100, 99], t: 180, F: [126, 142], H: [60, 82] }, b: { H: [55, 54] }, pre: bench, post: j => db(j.h) },
  dbincline: { a: { hip: [96, 110], t: -148, F: [126, 142], H: [68, 70] }, b: { H: [62, 41] }, pre: () => seat(84, 118, 28) + slab([98, 112], -148, 66, -12) + ln([62, 104], [62, 146], 'mf2', 5), post: j => db(j.h) },
  pushup: { a: { hip: [100, 112], t: -20, F: [36, 134], ft: 75, H: [143, 142] }, b: { hip: [103, 127], t: -7 } },
  row: { a: { hip: [78, 112], t: -78, F: [108, 142], H: [130, 76] }, b: { H: [102, 84] }, pre: j => seat(62, 118) + ln([102, 60], [99, 92], 'ms', 7) + ln([102, 92], [108, 146], 'mf2', 5) + stack(168, j.u) + cable([168, 76], j.h), post: j => ln([j.h[0], j.h[1] - 7], [j.h[0], j.h[1] + 7], 'wtl', 4) },
  dbrow: { a: { hip: [66, 104], t: -38, F: [22, 142], H: [103, 119] }, b: { H: [92, 95] }, pre: () => slab([62, 104], -38, 62, 13) + ln([92, 98], [92, 146], 'mf2', 5) + ln([72, 114], [72, 146], 'mf2', 5), post: j => db(j.h) },
  cablerow: { a: { hip: [62, 116], t: -86, F: [124, 124], ft: -80, H: [108, 84] }, b: { H: [80, 94] }, pre: j => box(36, 124, 56, 7) + box(58, 131, 6, 15) + box(132, 100, 6, 46) + stack(172, j.u) + cable([172, 92], j.h), post: j => ln([j.h[0], j.h[1] - 6], [j.h[0], j.h[1] + 6], 'wtl', 4) },
  onerow: { a: { hip: [78, 82], t: -8, F: [74, 142], L2: [85, 178], ft2: 180, H2: [128, 118], H: [122, 121] }, b: { H: [103, 94] }, pre: () => box(34, 122, 112, 7) + box(44, 129, 5, 17) + box(130, 129, 5, 17), post: j => db(j.h) },
  pulldown: { a: { hip: [82, 112], t: -96, F: [114, 142], H: [92, 24] }, b: { H: [97, 60] }, pre: j => seat(66, 118) + box(94, 96, 16, 7) + post(150, 4) + box(90, 4, 66, 5) + stack(160, j.u) + cable([94, 8], j.h), post: j => ln([j.h[0] - 8, j.h[1] + 2], [j.h[0] + 8, j.h[1] - 2], 'wtl', 5) },
  asstpull: { a: { hip: [92, 112], t: -88, L: [82, 176], ft: 180, H: [100, 22] }, b: { hip: [90, 84] }, pre: j => post(140, 4) + box(92, 16, 54, 5) + box(j.l.k[0] - 26, j.l.k[1] + 7, 38, 6) + ln([j.l.k[0] + 10, j.l.k[1] + 10], [142, j.l.k[1] + 10], 'mf2', 4) + stack(152, j.u), post: () => ci([100, 19], 4, 'wt') },
  straight: { a: { hip: [84, 76], t: -72, F: [90, 142], A: [-22, -16] }, b: { A: [76, 84] }, pre: j => stack(172, j.u) + box(168, 6, 6, 140) + cable([168, 12], j.h), post: j => ln([j.h[0] - 5, j.h[1]], [j.h[0] + 5, j.h[1]], 'wtl', 5) },
  facepull: { a: { hip: [84, 75], t: -92, F: [92, 142], F2: [70, 140], A: [0, 0] }, b: { A: [172, -25] }, pre: j => stack(172, j.u) + box(168, 6, 6, 140) + cable([168, 26], j.h) },
  pushdown: { a: { hip: [84, 75], t: -86, F: [88, 142], A: [97, -30] }, b: { A: [97, 78] }, pre: j => stack(140, j.u) + box(110, 4, 48, 5) + cable([112, 8], j.h), post: j => ln([j.h[0] - 6, j.h[1]], [j.h[0] + 6, j.h[1]], 'wtl', 5) },
  dbext: { a: { hip: [100, 99], t: 180, F: [126, 142], A: [-92, -205] }, b: { A: [-92, -92] }, pre: bench, post: j => db(j.h) },
  curl: { a: { hip: [84, 112], t: -95, F: [114, 142], A: [92, 86] }, b: { A: [86, -58] }, pre: () => seat(66, 118) + ln([72, 116], [66, 58], 'ms', 7), post: j => db(j.h) },
  cablecurl: { a: { hip: [84, 75], t: -90, F: [88, 142], A: [92, 70] }, b: { A: [86, -58] }, pre: j => stack(150, j.u) + cable([150, 138], j.h), post: j => ln([j.h[0] - 6, j.h[1]], [j.h[0] + 6, j.h[1]], 'wtl', 5) },
  deadbug: { a: { hip: [104, 135], t: 180, L: [-90, 0], L2: [-90, 0], ft: -90, ft2: -90, A: [-90, -90], A2: [-90, -90] }, b: { L: [-10, -8], A2: [-168, -172] } },
  birddog: { a: { hip: [72, 105], t: -10, L: [90, 178], ft: 180, L2: [90, 178], ft2: 180, H: [118, 142], A2: [90, 90] }, b: { L: [182, 180], ft: 100, A2: [-6, -4] } },
  sideplank: { a: { hip: [92, 136], t: -157, L: [8, 6], A: [92, 8], A2: [30, 60] }, b: { hip: [92, 126], t: -169, L: [22, 4] } },
  plank: { a: { hip: [94, 134], t: -18, F: [28, 136], ft: 75, A: [90, 2] }, b: { hip: [94, 125], t: -8 } },
  lateral: { front: 1, sit: 1, a: { A: [82, 86] }, b: { A: [2, 6] }, pre: () => box(82, 36, 36, 64) + box(76, 98, 48, 8), post: j => db(j.r) + db(j.l) },
  cablelat: { front: 1, one: 1, a: { A: [96, 112], A2: [120, 60] }, b: { A: [2, 6] }, pre: () => post(26, 20), post: j => cable([32, 138], j.r) },
  pecdeck: { front: 1, sit: 1, a: { A: [4, -8] }, b: { A: [38, 172] }, pre: () => box(84, 14, 32, 88) + box(76, 98, 48, 8) + post(30, 10) + post(164, 10) + box(30, 10, 140, 5), post: j => ln([j.r[0], j.r[1] - 9], [j.r[0], j.r[1] + 9], 'wtl', 5) + ln([j.l[0], j.l[1] - 9], [j.l[0], j.l[1] + 9], 'wtl', 5) },
  revpec: { front: 1, sit: 1, back: 1, a: { A: [20, 10, .3] }, b: { A: [0, -4, 1] }, pre: () => box(76, 98, 48, 8) + post(30, 10) + post(164, 10) + box(30, 10, 140, 5), post: j => ln([j.r[0], j.r[1] - 9], [j.r[0], j.r[1] + 9], 'wtl', 5) + ln([j.l[0], j.l[1] - 9], [j.l[0], j.l[1] + 9], 'wtl', 5) },
  cablefly: { front: 1, a: { A: [-8, -22] }, b: { A: [48, 158] }, pre: () => post(8, 6) + post(186, 6), post: j => cable([186, 12], j.r) + cable([14, 12], j.l) },
  dbfly: { front: 1, top: 1, a: { A: [2, -10] }, b: { A: [20, 172, .75] }, pre: () => box(84, 10, 32, 94), post: j => db(j.r) + db(j.l) },
  reardb: { front: 1, top: 1, a: { A: [40, 60, .3] }, b: { A: [2, 4, 1] }, pre: () => box(84, 30, 32, 76), post: j => db(j.r) + db(j.l) }
};

function figFrame(id, u) {
  const s = POSE[id], x = EX[id]; if (!s) return '';
  return (s.top ? '' : '<line class="floor" x1="4" x2="196" y1="147" y2="147"/>') + (s.front ? frontView : sideView)(s, u, x.m);
}
const figNote = id => { const s = POSE[id]; return s && s.top ? '위에서 본 모습' : s && s.back ? '뒤에서 본 모습' : s && s.front ? '앞에서 본 모습' : '옆에서 본 모습'; };
function figure(id) {
  if (!POSE[id]) return '';
  return `<figure class="figbox"><button class="figbtn" data-a="fig" aria-label="${EX[id].n} 동작 모형. 누르면 멈추거나 다시 움직입니다"><svg class="fig" data-fig="${id}" viewBox="0 0 200 152" aria-hidden="true">${figFrame(id, 1)}</svg></button>
    <figcaption>${figNote(id)} · <span class="key"></span> 쓰는 근육 · 누르면 멈춤</figcaption></figure>`;
}
let figStop = !!(window.matchMedia && matchMedia('(prefers-reduced-motion:reduce)').matches), figT = 0, figLast = 0;
function figLoop(now) {
  requestAnimationFrame(figLoop);
  if (now - figLast < 33) return;
  const dt = Math.min(100, now - figLast); figLast = now;
  if (figStop) return;
  const el = document.querySelectorAll('.fig'); if (!el.length) return;
  figT = (figT + dt) % 4000;
  const u = (1 - Math.cos(figT / 4000 * 2 * Math.PI)) / 2;
  el.forEach(e => { e.innerHTML = figFrame(e.dataset.fig, u); });
}
requestAnimationFrame(figLoop);
