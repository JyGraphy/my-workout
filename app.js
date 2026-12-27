'use strict';
const KEY = 'myfit.v1';
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fresh = () => ({
  v: 1, ready: false,
  set: { wake: '06:45', sleep: 7, wind: 75, weekly: 3, goal: null, cleared: false },
  weights: [], sessions: [], swaps: {}, noEq: {}, pref: {}, active: null
});

let S = load(), tab = 'home', chk = null, modal = null, toastT;

function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (valid(d)) return Object.assign(fresh(), d, { set: Object.assign(fresh().set, d.set) });
  } catch (e) { /* 저장 데이터가 없거나 깨짐 */ }
  return fresh();
}
function valid(d) { return !!d && d.v === 1 && Array.isArray(d.sessions) && Array.isArray(d.weights) && !!d.set; }
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); }
  catch (e) { toast('저장하지 못했습니다. 설정에서 백업해 주세요.'); }
}

/* ---------- 날짜 ---------- */
const pad = n => String(n).padStart(2, '0');
const ymd = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayNo = s => { const [y, m, d] = s.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 864e5); };
const today = () => dayNo(ymd());
const weekStart = n => n - (((n + 3) % 7) + 7) % 7; // 월요일 시작 (1970-01-01은 목요일)
const hm = m => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
const short = s => `${+s.slice(5, 7)}월 ${+s.slice(8, 10)}일`;

/* ---------- 계획 로직 ---------- */
// 다음 날 기상 시간을 기준으로 운동을 끝내야 하는 시각(분)
function finishBy() {
  const [h, m] = S.set.wake.split(':').map(Number);
  return ((h * 60 + m - S.set.sleep * 60 - S.set.wind) % 1440 + 1440) % 1440;
}
function minutesLeft(now = new Date()) {
  const n = now.getHours() * 60 + now.getMinutes();
  let f = finishBy();
  if (f < 720) f += 1440;           // 마감이 자정 이후인 경우
  const cur = n < 240 ? n + 1440 : n; // 새벽 4시 이전은 전날 밤으로 본다
  return Math.max(0, f - cur);
}
const lifts = () => S.sessions.filter(s => s.type !== 'W');
function nextType() {
  const l = lifts();
  return l.length ? { A: 'B', B: 'C', C: 'A' }[l[l.length - 1].type] : 'A';
}
function weekCount() {
  const w = weekStart(today());
  return lifts().filter(s => dayNo(s.d) >= w).length;
}
function gapDays() {
  const l = lifts();
  return l.length ? today() - dayNo(l[l.length - 1].d) : null;
}
// 복귀 초반은 세트를 적게: 완료 6회(약 2주)까지 2세트, 14일 이상 쉬면 다시 2세트
function baseSets() {
  const g = gapDays();
  return lifts().length < 6 || (g !== null && g >= 14) ? 2 : 3;
}
const usable = (id, noSpine) => !S.swaps[id] && !S.noEq[EX[id].eq] && !(noSpine && EX[id].spine);
// 쓸 수 있는 대체 운동 목록. 통증 때문에 바꿀 때와 가벼운 날에는 허리 부담이 큰 운동을 빼고 고른다
function options(id, light, avoid = []) {
  const ns = light || !!S.swaps[id], out = [];
  for (const a of [S.pref[id], ...EX[id].alts]) if (EX[a] && a !== id && usable(a, ns) && !avoid.includes(a) && !out.includes(a)) out.push(a);
  return out;
}
const resolve = (id, light, avoid) => usable(id, light) ? id : options(id, light, avoid)[0] || null;
const costOf = (id, sets) => EX[id].core ? sets * 1.6 + 0.5 : EX[id].heavy ? sets * 3.7 + 4 : sets * 2.4 + 1.5;
const setsOf = (id, n) => Math.min(n, EX[id].core ? 2 : EX[id].max || 9);

function makePlan(type, mins, light) {
  const sets = light ? 2 : baseSets();
  const warm = mins <= 30 ? 5 : 8;
  const minCardio = mins <= 30 ? 0 : mins <= 45 ? 5 : mins <= 60 ? 12 : 20;
  let budget = mins - warm - minCardio;
  const ids = [], from = {};
  for (const raw of PLANS[type].ex) {
    const id = resolve(raw, light, [...ids, ...PLANS[type].ex]);
    if (!id || ids.includes(id)) continue;
    const n = setsOf(id, mins <= 30 ? 2 : sets), c = costOf(id, n);
    if (c > budget) continue;
    budget -= c;
    ids.push(id); if (id !== raw) from[id] = raw;
  }
  const n = mins <= 30 ? 2 : sets;
  const cardio = Math.min(40, Math.max(0, Math.floor((minCardio + budget) / 5) * 5));
  return { warm, cardio, items: ids.map(id => ({ id, from: from[id], n: setsOf(id, n) })) };
}

function history(id) {
  const out = [];
  for (let i = S.sessions.length - 1; i >= 0; i--) {
    const e = (S.sessions[i].ex || []).find(x => x.id === id && x.sets.length);
    if (e) out.push({ d: S.sessions[i].d, light: S.sessions[i].light, ...e });
  }
  return out;
}
// 다음 무게 추천: 두 번 연속 모든 세트가 목표 상한이고 여유가 있으면 증가
function suggest(id, light) {
  const x = EX[id], h = history(id).filter(e => !e.pain);
  if (x.bw) return { kg: null, why: h.length ? `지난번 ${h[0].sets.map(s => s.reps).join('·')}${x.sec ? '초' : '회'}` : '맨몸으로 천천히 하세요' };
  if (!h.length) return { kg: null, why: `첫 기록입니다. ${x.r[1]}회 하고도 3~4회 더 할 수 있는 가벼운 무게로 시작하세요` };
  const last = h[0], kg = Math.max(...last.sets.map(s => s.kg || 0));
  const round = v => Math.max(0, Math.round(v / x.inc) * x.inc);
  if (today() - dayNo(last.d) >= 14) return { kg: round(kg * 0.8), why: '2주 이상 쉬어서 20% 낮췄습니다' };
  if (light) return { kg: round(kg * 0.8), why: '가벼운 날이라 20% 낮췄습니다' };
  const top = e => e.sets.length >= 2 && e.rir !== 0 && e.sets.every(s => s.reps >= x.r[1] && s.kg === kg);
  if (h.length >= 2 && !last.light && !h[1].light && top(last) && top(h[1]))
    return { kg: kg + x.inc, why: `두 번 연속 목표를 채워 ${x.inc}kg 올렸습니다` };
  return { kg, why: `지난번 ${kg}kg × ${last.sets.map(s => s.reps).join('·')}회` };
}

/* ---------- 공통 UI ---------- */
function toast(t) {
  const el = $('#toast'); el.textContent = t; el.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 2600);
}
function bodyMap(ms) {
  const view = (v, dx) => `<g transform="translate(${dx} 0)">
    <g class="sil"><circle cx="50" cy="17" r="10"/><rect x="45" y="25" width="10" height="9" rx="3"/>
    <path d="M33 33 Q50 29 67 33 Q74 36 70 55 L66 82 Q68 92 68 98 L32 98 Q32 92 34 82 L30 55 Q26 36 33 33Z"/>
    <path d="M27 36 Q19 42 19 58 L14 88 Q17 92 20 89 L28 60Z"/><path d="M73 36 Q81 42 81 58 L86 88 Q83 92 80 89 L72 60Z"/>
    <path d="M32 95 L49 95 L48 132 L46 172 L37 172 L34 134Z"/><path d="M68 95 L51 95 L52 132 L54 172 L63 172 L66 134Z"/></g>
    ${BODY.filter(b => b[0] === v).map(b => b[2].map(([x, y, a, c, r]) =>
      `<ellipse class="${ms.includes(b[1]) ? 'hit' : 'mus'}" cx="${x}" cy="${y}" rx="${a}" ry="${c}" transform="rotate(${r} ${x} ${y})"/>`).join('')).join('')}
    <text x="50" y="187" text-anchor="middle">${v === 'f' ? '앞' : '뒤'}</text></g>`;
  return `<svg class="body" viewBox="0 0 210 192" role="img" aria-label="자극 부위">${view('f', 0)}${view('b', 110)}</svg>`;
}

function render() {
  const inWork = S.active && tab === 'work';
  $('#nav').hidden = !S.ready || inWork || !!chk;
  let h;
  if (!S.ready) h = vWelcome();
  else if (chk) h = vCheck();
  else if (inWork) h = vWork();
  else h = ({ home: vHome, log: vLog, set: vSet }[tab] || vHome)();
  $('#app').innerHTML = h;
  document.querySelectorAll('#nav button').forEach(b => b.setAttribute('aria-current', b.dataset.v === tab ? 'page' : 'false'));
  $('#modal').hidden = !modal;
  $('#modal').innerHTML = modal ? `<div class="sheet" role="dialog" aria-modal="true">${modal}</div>` : '';
}
function go(t) { tab = t; modal = null; render(); scrollTo(0, 0); }

/* ---------- 첫 실행 ---------- */
function vWelcome() {
  return `<h1>내 하루에 맞춘 운동</h1>
  <p class="mut">언제 퇴근하든, 도착한 시간에 맞춰 오늘 할 운동을 짜 드립니다.</p>
  <form id="fWelcome" class="card">
    <label>현재 체중 (kg)<input name="kg" type="number" inputmode="decimal" step="0.1" min="30" max="300" required></label>
    <label>1차 목표 체중 (kg)<input name="goal" type="number" inputmode="decimal" step="0.1" min="30" max="300"></label>
    <p class="mut sm">현재 체중의 5% 정도를 줄이는 목표부터 잡는 것이 좋습니다.</p>
    <label>평일 기상 시간<input name="wake" type="time" value="06:45" required></label>
    <label class="row"><input name="cleared" type="checkbox"><span>허리 통증이 심하지 않고 <b>일상생활과 운동에 지장이 없습니다</b></span></label>
    <p class="mut sm">해당하지 않으면 체크하지 마세요. 가벼운 모드로 시작하며, 나중에 설정에서 바꿀 수 있습니다.</p>
    <button class="pri">시작하기</button>
  </form>
  <p class="mut sm">기록은 이 기기에만 저장됩니다. 이 앱은 진단이나 치료를 대신하지 않습니다.</p>`;
}

/* ---------- 홈 ---------- */
function vHome() {
  const t = nextType(), p = PLANS[t], c = weekCount(), W = S.set.weekly, left = minutesLeft(), g = gapDays();
  const last = S.sessions[S.sessions.length - 1];
  const musc = [...new Set(p.ex.map(id => resolve(id)).filter(Boolean).flatMap(id => EX[id].m))];
  const rest = last && last.d === ymd() ? '오늘 운동을 마쳤습니다. 푹 쉬세요.'
    : c >= W ? '이번 주 목표를 채웠습니다. 쉬거나 가볍게 걸어도 충분합니다.'
    : g === 1 ? '어제 운동했습니다. 하루 쉬는 편이 좋지만, 이번 주 시간이 없다면 해도 됩니다.' : '';
  if (S.active) return `<h1>운동이 진행 중입니다</h1><div class="card"><p>${PLANS[S.active.type].n}</p>
    <button class="pri" data-a="resume">이어서 하기</button></div>`;
  return `<header class="top"><p class="mut">${new Date().toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' })}</p><h1>오늘 운동</h1></header>
  <section class="card"><div class="between"><b>이번 주</b><span>${c} / ${W}회</span></div>
    <div class="dots" aria-hidden="true">${Array.from({ length: Math.max(W, c) }, (_, i) => `<i class="${i < c ? 'on' : ''}"></i>`).join('')}</div>
    ${rest ? `<p class="mut">${rest}</p>` : ''}</section>
  <section class="card"><p class="mut">다음 차례</p><h2>${p.n}</h2><p>${p.f}</p>${bodyMap(musc)}
    <p class="mut">${left > 0 && left < 240 ? `수면 시간을 지키려면 <b>${hm(finishBy())}</b>까지 마치세요. 지금부터 ${left}분 남았습니다.` : left === 0 ? '지금 운동하면 수면 시간이 부족해집니다. 오늘은 쉬는 것을 권합니다.' : `평일에는 ${hm(finishBy())}까지 마치는 것이 좋습니다.`}</p>
    <button class="pri" data-a="check">헬스장 도착, 시작하기</button></section>
  <section class="card"><b>연장 근무로 헬스장에 못 가나요?</b><p class="mut">10분 이상 걷고 기록하세요. 근력 운동 순서는 그대로 유지됩니다.</p>
    <button data-a="walk">걷기 기록하기</button></section>`;
}

/* ---------- 시작 전 체크 ---------- */
function openCheck() {
  const l = minutesLeft();
  const fit = [90, 60, 45, 30].find(x => x <= l) || 30;
  chk = { mins: l >= 240 ? 60 : fit, back: 0, leg: false, red: false, tired: false };
  render(); scrollTo(0, 0);
}
function mode() {
  if (chk.red) return 'red';
  if (chk.leg || chk.back >= 7) return 'stop';
  if (chk.back >= 4 || chk.tired || !S.set.cleared) return 'light';
  return 'ok';
}
function vCheck() {
  const m = mode(), left = minutesLeft(), over = left < 240 && chk.mins > left;
  let out;
  if (m === 'red') out = `<div class="card bad"><h2>⛔ 지금 바로 응급실로 가세요</h2><p>신경이 심하게 눌리는 응급 상황(마미증후군)일 수 있습니다. 운동하지 말고, 119에 연락하거나 응급실로 가세요.</p></div>`;
  else if (m === 'stop') out = `<div class="card warn"><h2>⚠️ 오늘은 근력 운동을 쉬세요</h2><p>통증이 심하거나 다리 증상이 새로 생겼거나 심해졌다면 진료를 먼저 받으세요. 다리 힘이 빠지거나 증상이 빠르게 나빠지면 미루지 말고 바로 진료받으세요.</p></div>`;
  else {
    const t = nextType(), p = makePlan(t, chk.mins, m === 'light');
    out = `<div class="card"><h2>${PLANS[t].n}${m === 'light' ? ' · 가벼운 모드' : ''}</h2>
      ${m === 'light' ? `<p class="mut">세트와 무게를 줄이고, 허리 부담이 큰 운동은 바꿨습니다.${!S.set.cleared ? ' 허리 상태가 괜찮다면 설정에서 해제할 수 있습니다.' : ''}</p>` : ''}
      <ul class="plan"><li><span>웜업</span><span>${p.warm}분</span></li>${p.items.map(i => `<li><span>${EX[i.id].n}${i.from ? `<br><small>${EX[i.from].n} 대신</small>` : ''}</span><span>${i.n}세트</span></li>`).join('')}
      ${p.cardio ? `<li><span>걷기 또는 달리기</span><span>${p.cardio}분</span></li>` : ''}</ul>
      <button class="link wide" data-a="eq">헬스장에 없는 기구가 있나요?</button><button class="pri" data-a="start">운동 시작</button></div>`;
  }
  return `<button class="link" data-a="closeCheck">‹ 돌아가기</button><h1>오늘 상태</h1>
  <section class="card"><b>운동할 수 있는 시간</b><div class="seg">${[30, 45, 60, 90, 120].map(x => `<button data-a="mins" data-v="${x}" aria-pressed="${chk.mins === x}">${x}분</button>`).join('')}</div>
    ${over ? `<p class="note">⚠️ 이대로 하면 수면 시간이 줄어듭니다. ${left >= 30 ? `${left}분 이내를 권합니다.` : '오늘은 짧게 하거나 쉬세요.'}</p>` : ''}</section>
  <section class="card"><div class="between"><b>지금 허리 통증</b><span id="bk">${chk.back} / 10</span></div>
    <input type="range" min="0" max="10" value="${chk.back}" id="back" aria-label="허리 통증 0에서 10">
    <label class="row"><input type="checkbox" data-c="leg" ${chk.leg ? 'checked' : ''}><span>다리 저림이나 힘 빠짐이 새로 생겼거나 심해졌다</span></label>
    <label class="row"><input type="checkbox" data-c="red" ${chk.red ? 'checked' : ''}><span>회음부·항문 주변 감각이 둔하거나, 소변·대변 조절이 갑자기 어렵거나, 양쪽 다리에 심한 증상이 있다</span></label>
    <label class="row"><input type="checkbox" data-c="tired" ${chk.tired ? 'checked' : ''}><span>잠이 부족하거나 많이 피곤하다</span></label></section>${out}`;
}

/* ---------- 운동 진행 ---------- */
function mkItem(i, light) { return { id: i.id, n: i.n, sets: [], pain: false, rir: null, kg: suggest(i.id, light).kg, reps: EX[i.id].r[0] }; }
function start() {
  const m = mode(); if (m === 'red' || m === 'stop') return;
  const light = m === 'light', type = nextType(), p = makePlan(type, chk.mins, light);
  S.active = { d: ymd(), t0: Date.now(), type, light, back: chk.back, warm: p.warm, cardio: p.cardio, i: -1, items: p.items.map(i => mkItem(i, light)), rest: null };
  chk = null; save(); wake(); go('work');
}
function vWork() {
  const a = S.active, tot = a.items.length + 2, pos = a.i + 2;
  const head = `<div class="between"><button class="link" data-a="quit">그만하기</button><span class="mut">${pos} / ${tot}</span></div>
    <div class="bar" aria-hidden="true"><i style="width:${pos / tot * 100}%"></i></div>`;
  if (a.i < 0) return `${head}<h1>웜업 ${a.warm}분</h1><div class="card"><ul class="ticks">${WARM.map(w => `<li>${w}</li>`).join('')}</ul>
    <p class="note">허리를 깊게 숙이거나 비트는 스트레칭은 하지 마세요.</p></div>
    <button class="pri" data-a="next">웜업 완료</button>`;
  if (a.i >= a.items.length) return `${head}<h1>${a.cardio ? `유산소 ${a.cardio}분` : '마무리'}</h1><div class="card">
    ${a.cardio ? `<ul class="ticks"><li>경사 걷기: 4.5~5.5km/h, 경사 3~8%</li>${a.light ? '' : '<li>또는 편한 속도로 달리기</li>'}<li>짧은 문장으로 대화할 수 있는 강도</li><li>손잡이에 기대거나 허리를 숙이지 않기</li><li>불편하면 경사를 0으로 낮추기</li></ul>` : '<p>천천히 2~3분 걸으며 숨을 고르세요.</p>'}</div>
    <form id="fEnd" class="card"><label>실제로 한 유산소 (분)<input name="c" type="number" inputmode="numeric" min="0" max="300" value="${a.cardio}"></label>
    <label>운동 후 허리 통증 (0~10)<input name="b" type="number" inputmode="numeric" min="0" max="10" value="${a.back}" required></label>
    <button class="pri">운동 완료</button></form>`;
  const it = a.items[a.i], x = EX[it.id], u = x.sec ? '초' : '회', done = it.sets.length, sg = suggest(it.id, a.light), fin = done >= it.n;
  return `${head}<h1>${x.n}</h1><p class="mut">${x.mt} · ${x.r[0]}~${x.r[1]}${u} × ${it.n}세트</p>
  <div class="card">${bodyMap(x.m)}<ul class="ticks">${x.cue.map(c => `<li>${c}</li>`).join('')}</ul><p class="note"><b>허리 보호</b> ${x.back}</p></div>
  <div class="card"><p class="mut">${sg.why}</p>
    ${!done && !x.bw ? '<p class="sm">본 세트 전에 ' + (x.heavy ? '빈 바 10회 → 본 무게의 50% 5회 → 75% 3회로 풀어 주세요. 데드리프트는 가벼운 원판이나 받침으로 바 높이를 맞추세요.' : '절반 정도 무게로 10회 가볍게 풀어 주세요.') + '</p>' : ''}
    <ol class="sets">${it.sets.map((s, i) => `<li><span>${i + 1}세트</span><b>${x.bw ? '' : s.kg + 'kg × '}${s.reps}${u}</b><button class="link" data-a="undo" data-v="${i}" aria-label="${i + 1}세트 삭제">삭제</button></li>`).join('')}</ol>
    ${fin ? `<b>마지막 세트에서 몇 ${u} 더 할 수 있었나요?</b><div class="seg">${[[0, '한계'], [2, '1~3' + u], [4, '4' + u + ' 이상']].map(([v, l]) => `<button data-a="rir" data-v="${v}" aria-pressed="${it.rir === v}">${l}</button>`).join('')}</div>
      <button class="pri" data-a="next">다음으로</button>`
    : `<b>${done + 1}세트</b><div class="inp">${x.bw ? '' : step('kg', '무게 (kg)', it.kg === null ? '' : it.kg)}${step('reps', x.sec ? '시간 (초)' : '횟수', it.reps)}</div>
      <button class="pri" data-a="done">세트 완료</button>`}</div>
  <div class="two"><button data-a="hurt">허리가 불편해요</button><button data-a="busy">다른 운동으로</button></div>
  ${fin ? '' : '<button class="link wide" data-a="next">이 운동 건너뛰기</button>'}`;
}
const step = (k, l, v) => `<div><label for="i_${k}">${l}</label><div class="stp"><button data-a="stp" data-k="${k}" data-v="-1" aria-label="${l} 줄이기">−</button>
  <input id="i_${k}" type="number" inputmode="decimal" step="any" min="0" value="${v}"><button data-a="stp" data-k="${k}" data-v="1" aria-label="${l} 늘리기">+</button></div></div>`;

const cur = () => S.active && S.active.items[S.active.i];
function finish(cardio, after) {
  const a = S.active, ex = a.items.filter(i => i.sets.length || i.pain).map(i => ({ id: i.id, sets: i.sets, pain: i.pain, rir: i.rir }));
  const any = ex.some(e => e.sets.length);
  if (any || cardio > 0) S.sessions.push({ d: a.d, type: any ? a.type : 'W', min: Math.max(1, Math.round((Date.now() - a.t0) / 6e4)), light: a.light, back: a.back, after, cardio, ex });
  S.active = null; save(); hideRest(); unwake(); go('home');
  const worse = after !== null && after - a.back >= 2;
  if (worse) { modal = `<h2>허리 통증이 늘었습니다</h2><p>다음 운동 전에는 통증이 평소 수준으로 돌아왔는지 확인하세요. 하루가 지나도 심하거나 다리로 뻗치면 진료를 받으세요.</p><button class="pri" data-a="close">확인</button>`; render(); }
  else toast(any || cardio > 0 ? '운동을 저장했습니다. 수고하셨습니다!' : '기록 없이 종료했습니다.');
}
const others = () => S.active.items.filter((_, n) => n !== S.active.i).map(i => i.id);
function swapTo(pain, pick) {
  const a = S.active, it = cur(); if (!it) return;
  if (pain) { it.pain = true; S.swaps[it.id] = true; }
  const alt = pick || options(it.id, a.light, others())[0];
  modal = null;
  if (alt) { a.items.splice(a.i + 1, 0, mkItem({ id: alt, n: setsOf(alt, Math.max(1, it.n - it.sets.length)) }, a.light)); if (!it.sets.length && !pain) a.items.splice(a.i, 1); else a.i++; }
  else a.i++;
  hideRest(); save(); render(); scrollTo(0, 0);
  toast(alt ? `${EX[alt].n}(으)로 바꿨습니다` : '바꿀 운동이 없어 다음으로 넘어갑니다');
}
// 없는 기구를 표시하면 아직 시작하지 않은 뒤쪽 운동도 함께 바꾼다
function fixRest() {
  const a = S.active;
  for (let k = a.items.length - 1; k > a.i; k--) {
    const it = a.items[k]; if (it.sets.length || usable(it.id, a.light)) continue;
    const alt = options(it.id, a.light, a.items.map(x => x.id))[0];
    if (alt) a.items[k] = mkItem({ id: alt, n: setsOf(alt, it.n) }, a.light); else a.items.splice(k, 1);
  }
}

/* ---------- 휴식 타이머 ---------- */
let ac = null, wl = null;
function audio() { try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); ac.resume(); } catch (e) { ac = null; } }
function beep() {
  if (!ac) return;
  [0, .25, .5].forEach(t => { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = 880; g.gain.value = .25; o.connect(g).connect(ac.destination); o.start(ac.currentTime + t); o.stop(ac.currentTime + t + .15); });
}
async function wake() { try { if (navigator.wakeLock && !wl) { wl = await navigator.wakeLock.request('screen'); wl.addEventListener('release', () => { wl = null; }); } } catch (e) { wl = null; } }
function unwake() { if (wl) wl.release(); wl = null; }
function hideRest() { if (S.active) S.active.rest = null; $('#rest').hidden = true; }
function tick() {
  const r = S.active && S.active.rest;
  if (!r) { $('#rest').hidden = true; return; }
  const s = Math.ceil((r - Date.now()) / 1000);
  if (s <= 0) { if (s > -5) { beep(); toast('휴식 끝! 다음 세트를 시작하세요.'); } hideRest(); save(); return; }
  $('#rest').hidden = false; $('#restT').textContent = `${Math.floor(s / 60)}:${pad(s % 60)}`;
}
setInterval(tick, 250);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { if (S.active) wake(); else if (!chk && !modal && tab === 'home') render(); } });

/* ---------- 기록 ---------- */
const avg7 = end => { const v = S.weights.filter(w => dayNo(w.d) <= end && dayNo(w.d) > end - 7); return v.length ? v.reduce((a, w) => a + w.kg, 0) / v.length : null; };
function pace() {
  const n = today(), a = avg7(n), b = avg7(n - 14);
  if (a === null || b === null) return { t: '2주 이상 재면 감량 속도를 알려 드립니다.' };
  const wk = (b - a) / 2, pc = wk / b * 100;
  if (pc > 1) return { t: `주 ${wk.toFixed(1)}kg 감량 중입니다. 너무 빠르면 근육도 빠지기 쉬우니 식사량을 조금 늘리세요.` };
  if (pc >= 0.3) return { t: `주 ${wk.toFixed(1)}kg 감량 중입니다. 좋은 속도이니 지금처럼 유지하세요.` };
  if (pc > -0.2) return { t: '체중이 거의 그대로입니다. 간식·음료·야식부터 하루 200~300kcal 정도 줄여 보세요.' };
  return { t: `주 ${(-wk).toFixed(1)}kg 늘고 있습니다. 식사 기록을 며칠만 해 보세요.` };
}
function chart() {
  const w = S.weights.slice(-60);
  if (w.length < 2) return '<p class="mut">체중을 두 번 이상 기록하면 그래프가 나타납니다.</p>';
  const g = S.set.goal, W = 340, H = 180, L = 34, R = 44, T = 14, B = 24;
  const xs = w.map(p => dayNo(p.d)), ys = w.map(p => p.kg).concat(g ? [g] : []);
  const lo = Math.floor(Math.min(...ys) - 1), hi = Math.ceil(Math.max(...ys) + 1), x0 = xs[0], x1 = Math.max(xs[xs.length - 1], x0 + 1);
  const X = d => L + (d - x0) / (x1 - x0) * (W - L - R), Y = k => T + (hi - k) / (hi - lo) * (H - T - B);
  const mid = Math.round((lo + hi) / 2), e = w[w.length - 1];
  return `<div class="chart"><svg id="wc" viewBox="0 0 ${W} ${H}" role="img" aria-label="체중 변화. 최근 ${e.kg}kg">
    ${[lo, mid, hi].map(k => `<line class="grid" x1="${L}" x2="${W - R}" y1="${Y(k)}" y2="${Y(k)}"/><text x="${L - 6}" y="${Y(k) + 4}" text-anchor="end">${k}</text>`).join('')}
    ${g ? `<line class="goal" x1="${L}" x2="${W - R}" y1="${Y(g)}" y2="${Y(g)}"/><text x="${W - R + 4}" y="${Y(g) + 4}">목표</text>` : ''}
    <polyline class="ln" points="${w.map((p, i) => X(xs[i]).toFixed(1) + ',' + Y(p.kg).toFixed(1)).join(' ')}"/>
    <circle class="pt" cx="${X(xs[xs.length - 1])}" cy="${Y(e.kg)}" r="4.5"/><text class="v" x="${X(xs[xs.length - 1]) + 8}" y="${Y(e.kg) + (g && Math.abs(Y(g) - Y(e.kg)) < 14 ? -8 : 4)}">${e.kg}</text>
    <text x="${L}" y="${H - 6}">${short(w[0].d)}</text><text x="${W - R}" y="${H - 6}" text-anchor="end">${short(e.d)}</text>
    <line id="wx" class="cross" y1="${T}" y2="${H - B}" visibility="hidden"/></svg><p id="wt" class="mut sm">그래프를 누르면 날짜별 체중이 보입니다.</p></div>`;
}
function vLog() {
  const a = avg7(today()), tdy = S.weights.find(w => w.d === ymd());
  const names = { A: '전신 A', B: '전신 B', C: '전신 C', W: '걷기' };
  const rec = S.sessions.map((s, i) => ({ s, i })).slice(-30).reverse();
  return `<h1>기록</h1><section class="card"><b>체중</b><form id="fKg" class="inline"><input name="kg" type="number" inputmode="decimal" step="0.1" min="30" max="300" placeholder="오늘 체중" aria-label="오늘 체중 kg" value="${tdy ? tdy.kg : ''}" required><button>저장</button></form>
    ${a ? `<p>최근 7일 평균 <b>${a.toFixed(1)}kg</b>${S.set.goal ? ` · 목표까지 ${Math.max(0, a - S.set.goal).toFixed(1)}kg` : ''}</p>` : ''}${chart()}<p class="mut">${pace().t}</p>
    <p class="mut sm">아침에 화장실을 다녀온 뒤 재면 가장 정확합니다.</p>
    ${S.weights.length ? `<details><summary>체중 기록 표</summary><table>${S.weights.slice(-30).reverse().map(w => `<tr><td>${short(w.d)}</td><td>${w.kg}kg</td></tr>`).join('')}</table></details>` : ''}</section>
  <h2>운동</h2>${rec.length ? rec.map(({ s, i }) => `<details class="card"><summary>${short(s.d)} · ${names[s.type]}${s.light ? ' (가볍게)' : ''}<span class="mut"> ${s.type === 'W' ? s.cardio : s.min}분</span></summary>
    ${(s.ex || []).map(e => `<p>${EX[e.id] ? EX[e.id].n : esc(e.id)}${e.pain ? ' · 불편함' : ''}<br><span class="mut">${e.sets.map(z => (z.kg !== null ? z.kg + 'kg×' : '') + z.reps).join(', ') || '기록 없음'}</span></p>`).join('')}
    ${s.type !== 'W' ? `<p class="mut">유산소 ${s.cardio}분 · 허리 통증 ${s.back}${s.after !== null ? ' → ' + s.after : ''}</p>` : ''}
    <button class="link" data-a="delS" data-v="${i}">이 기록 삭제</button></details>`).join('') : '<p class="mut">아직 운동 기록이 없습니다.</p>'}`;
}

/* ---------- 설정 ---------- */
function vSet() {
  const s = S.set, lw = S.weights[S.weights.length - 1], sw = Object.keys(S.swaps).filter(k => EX[k]);
  const ref = s.goal || (lw && lw.kg);
  return `<h1>설정</h1><form id="fSet" class="card">
    <label>평일 기상 시간<input name="wake" type="time" value="${esc(s.wake)}" required></label>
    <label>목표 수면 시간 (시간)<input name="sleep" type="number" inputmode="decimal" step="0.5" min="5" max="10" value="${s.sleep}" required></label>
    <label>운동 후 잠들기까지 (분)<input name="wind" type="number" inputmode="numeric" step="5" min="30" max="180" value="${s.wind}" required></label>
    <p class="mut sm">귀가, 샤워, 식사 시간을 포함합니다. 현재 설정으로는 ${hm(finishBy())}까지 운동을 마쳐야 합니다.</p>
    <label>주당 목표 횟수<input name="weekly" type="number" inputmode="numeric" min="1" max="6" value="${s.weekly}" required></label>
    <label>목표 체중 (kg)<input name="goal" type="number" inputmode="decimal" step="0.1" min="30" max="300" value="${s.goal || ''}"></label>
    <label class="row"><input name="cleared" type="checkbox" ${s.cleared ? 'checked' : ''}><span>허리 통증이 심하지 않고 일상생활과 운동에 지장이 없음</span></label>
    <button class="pri">저장</button></form>
  ${sw.length ? `<section class="card"><b>불편해서 뺀 운동</b><p class="mut">통증이 사라진 뒤, 가벼운 무게로 다시 시도하세요.</p>${sw.map(k => `<div class="between"><span>${EX[k].n}</span><button data-a="unswap" data-v="${k}">다시 넣기</button></div>`).join('')}</section>` : ''}
  <section class="card"><b>우리 헬스장 기구</b><p class="mut">${Object.keys(S.noEq).length ? '없는 기구: ' + Object.keys(S.noEq).filter(k => EQ[k]).map(k => EQ[k]).join(', ') : '모든 기구가 있는 것으로 설정되어 있습니다.'}</p><button data-a="eq">기구 설정</button></section>
  <section class="card"><b>감량 식사 기준</b>${ref ? `<p>단백질 하루 약 <b>${Math.round(ref * 1.6 / 5) * 5}g</b> (목표 체중 × 1.6g)</p>` : ''}
    <p class="mut">늦게 운동하는 날에는 17시쯤 식사나 간식을 먹고, 운동 후에는 단백질 위주로 가볍게 드세요. 신장 질환이 있다면 단백질 양을 의사와 상의하세요.</p></section>
  <section class="card"><b>스쿼트·데드리프트 원칙</b><p class="mut">1~3회 더 할 수 있을 때 세트를 끝내고, 1회 최대 무게 측정은 하지 마세요. 허리 통증이 4 이상인 날에는 앱이 다른 운동으로 바꿉니다.</p></section>
  <section class="card"><b>백업</b><p class="mut">한 달에 한 번 정도 파일로 저장해 두세요.</p><div class="two"><button data-a="export">내보내기</button><button data-a="import">불러오기</button></div>
    <input id="file" type="file" accept=".json,application/json" hidden></section>`;
}

/* ---------- 이벤트 ---------- */
const num = v => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
function setWeight(kg) {
  S.weights = S.weights.filter(w => w.d !== ymd()); S.weights.push({ d: ymd(), kg: Math.round(kg * 10) / 10 });
  S.weights.sort((a, b) => a.d < b.d ? -1 : 1);
}
function keepInputs() { // 화면을 다시 그리기 전에 입력값 보존
  const it = cur(); if (!it) return;
  const k = $('#i_kg'), r = $('#i_reps');
  if (k) it.kg = num(k.value); if (r) it.reps = num(r.value);
}
const ACT = {
  tab: v => go(v), check: openCheck, closeCheck: () => { chk = null; render(); }, resume: () => { wake(); go('work'); },
  mins: v => { chk.mins = +v; render(); }, start, close: () => { modal = null; render(); },
  walk: () => { modal = `<h2>걷기 기록</h2><form id="fWalk"><label>걸은 시간 (분)<input name="m" type="number" inputmode="numeric" min="1" max="300" value="10" required></label><button class="pri">저장</button></form><button class="link wide" data-a="close">취소</button>`; render(); },
  next: () => { keepInputs(); S.active.i++; hideRest(); save(); render(); scrollTo(0, 0); },
  stp: (v, b) => {
    const el = $('#i_' + b.dataset.k), it = cur(), by = b.dataset.k === 'kg' ? EX[it.id].inc : EX[it.id].sec ? 5 : 1;
    el.value = Math.max(0, Math.round(((num(el.value) || 0) + v * by) * 100) / 100); keepInputs();
  },
  done: () => {
    keepInputs(); const it = cur(), bw = EX[it.id].bw;
    if (!it.reps || it.reps <= 0) return toast('횟수를 입력하세요');
    if (!bw && it.kg === null) return toast('무게를 입력하세요');
    it.sets.push({ kg: bw ? null : it.kg, reps: Math.round(it.reps) }); audio();
    S.active.rest = Date.now() + (EX[it.id].heavy ? 180 : EX[it.id].core ? 45 : ['legpress', 'smith', 'goblet', 'split', 'dbrdl', 'row', 'dbrow', 'cablerow', 'onerow', 'chest', 'bench', 'dbpress', 'incline', 'dbincline', 'pushup', 'pulldown', 'asstpull'].includes(it.id) ? 120 : 75) * 1000;
    save(); render(); tick();
  },
  undo: v => { keepInputs(); cur().sets.splice(+v, 1); cur().rir = null; save(); render(); },
  rir: v => { cur().rir = +v; save(); render(); if (+v === 0) toast('다음에는 1~3회 남기고 끝내세요. 허리에 더 안전합니다.'); },
  restSkip: () => { hideRest(); save(); }, restAdd: () => { if (S.active && S.active.rest) { S.active.rest += 30000; save(); tick(); } },
  busy: () => {
    keepInputs(); const it = cur(), x = EX[it.id], o = options(it.id, S.active.light, others());
    modal = `<h2>${x.n} 대신 할 운동</h2>${x.eq ? `<label class="row"><input type="checkbox" id="gone"><span>우리 헬스장에 <b>${EQ[x.eq]}</b>이(가) 없어요<br><small>체크하면 다음부터도 고른 운동으로 바꿉니다</small></span></label>` : ''}
      ${o.map(k => `<button data-a="pick" data-v="${k}">${EX[k].n}<br><small>${EX[k].eq ? EQ[EX[k].eq] : '기구 필요 없음'} · ${EX[k].mt}</small></button>`).join('') || '<p>지금 쓸 수 있는 대체 운동이 없습니다.</p>'}
      ${o.length ? '' : '<button data-a="pick" data-v="">이 운동 건너뛰기</button>'}<button class="link wide" data-a="close">취소</button>`; render();
  },
  pick: v => {
    const it = cur(), eq = EX[it.id].eq, g = $('#gone');
    if (g && g.checked) { S.noEq[eq] = true; if (v) S.pref[it.id] = v; }
    // 같은 기구를 쓰는 대체 운동을 골랐다면 쓸 수 없으므로 다시 고른다
    const alt = v && usable(v, S.active.light) ? v : '';
    swapTo(false, alt); fixRest(); save(); render();
  },
  eq: () => {
    modal = `<h2>우리 헬스장 기구</h2><p class="mut">없는 기구는 체크를 해제하세요. 해당 운동은 자동으로 바뀝니다.</p>${Object.keys(EQ).map(k => `<label class="row"><input type="checkbox" data-eq="${k}" ${S.noEq[k] ? '' : 'checked'}><span>${EQ[k]}</span></label>`).join('')}<button class="pri" data-a="close">완료</button>`; render();
  },
  hurt: () => {
    keepInputs();
    modal = `<h2>어떤 느낌인가요?</h2><button data-a="painSwap">허리가 뻐근하거나 아프다<br><small>이 운동을 빼고 다른 운동으로 바꿉니다</small></button>
      <button data-a="painStop">통증이 다리로 뻗치거나, 저리거나, 힘이 빠진다<br><small>오늘 운동을 끝냅니다</small></button><button class="link wide" data-a="close">취소</button>`; render();
  },
  painSwap: () => {
    const a = S.active, prev = a.items.filter(i => i.pain).length;
    swapTo(true);
    if (prev >= 1) { modal = '<h2>오늘은 여기까지 하세요</h2><p>두 가지 운동에서 허리가 불편했습니다. 근력 운동은 멈추고, 불편하지 않다면 평지를 가볍게 걷고 마무리하세요.</p><button class="pri" data-a="toEnd">마무리하기</button>'; render(); }
  },
  toEnd: () => { S.active.i = S.active.items.length; S.active.cardio = 0; modal = null; hideRest(); save(); render(); },
  painStop: () => {
    const it = cur(); if (it) { it.pain = true; S.swaps[it.id] = true; }
    finish(0, null);
    modal = '<h2>운동을 멈췄습니다</h2><p>편한 자세로 쉬고, 증상이 가라앉지 않으면 진료를 받으세요. 다리 힘이 빠지거나 증상이 빠르게 나빠지면 바로 진료받으세요.</p><p><b>회음부 감각이 둔하거나 소변·대변 조절이 어려우면 즉시 응급실로 가세요.</b></p><button class="pri" data-a="close">확인</button>'; render();
  },
  quit: () => { keepInputs(); modal = '<h2>운동을 끝낼까요?</h2><p>완료한 세트는 저장됩니다.</p><button class="pri" data-a="quitOk">저장하고 끝내기</button><button class="link wide" data-a="close">계속하기</button>'; render(); },
  quitOk: () => finish(0, null),
  delS: v => { modal = `<h2>이 기록을 삭제할까요?</h2><p>되돌릴 수 없습니다.</p><button class="pri" data-a="delOk" data-v="${+v}">삭제</button><button class="link wide" data-a="close">취소</button>`; render(); },
  delOk: v => { S.sessions.splice(+v, 1); modal = null; save(); render(); },
  unswap: v => { delete S.swaps[v]; save(); render(); },
  export: async () => {
    const name = `운동기록_${ymd()}.json`, blob = new Blob([JSON.stringify(S)], { type: 'application/json' });
    const f = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); } catch (e) { if (e.name !== 'AbortError') toast('내보내지 못했습니다'); } return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },
  import: () => $('#file').click()
};
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && ACT[b.dataset.a]) ACT[b.dataset.a](b.dataset.v, b); });
document.addEventListener('input', e => { if (e.target.id === 'back') { chk.back = +e.target.value; $('#bk').textContent = chk.back + ' / 10'; } });
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.id === 'back') render();
  else if (t.dataset.eq) { if (t.checked) delete S.noEq[t.dataset.eq]; else S.noEq[t.dataset.eq] = true; save(); }
  else if (t.dataset.c) { chk[t.dataset.c] = t.checked; render(); }
  else if (t.id === 'i_kg' || t.id === 'i_reps') { keepInputs(); save(); }
  else if (t.id === 'file' && t.files[0]) {
    try { const d = JSON.parse(await t.files[0].text()); if (!valid(d)) throw 0; localStorage.setItem(KEY, JSON.stringify(d)); S = load(); save(); go('home'); toast('기록을 불러왔습니다'); }
    catch (x) { toast('올바른 백업 파일이 아닙니다'); }
  }
});
document.addEventListener('submit', e => {
  e.preventDefault(); const f = new FormData(e.target), id = e.target.id;
  if (id === 'fWelcome') { setWeight(num(f.get('kg'))); Object.assign(S.set, { goal: num(f.get('goal')), wake: f.get('wake'), cleared: !!f.get('cleared') }); S.ready = true; save(); go('home'); }
  if (id === 'fKg') { setWeight(num(f.get('kg'))); save(); render(); toast('체중을 저장했습니다'); }
  if (id === 'fSet') { Object.assign(S.set, { wake: f.get('wake'), sleep: num(f.get('sleep')), wind: num(f.get('wind')), weekly: num(f.get('weekly')), goal: num(f.get('goal')), cleared: !!f.get('cleared') }); save(); render(); toast('저장했습니다'); }
  if (id === 'fEnd') finish(num(f.get('c')) || 0, num(f.get('b')));
  if (id === 'fWalk') { S.sessions.push({ d: ymd(), type: 'W', min: num(f.get('m')), cardio: num(f.get('m')), light: false, back: 0, after: null, ex: [] }); modal = null; save(); render(); toast('걷기를 기록했습니다'); }
});
document.addEventListener('pointerdown', chartTip); document.addEventListener('pointermove', chartTip);
function chartTip(e) {
  const s = e.target.closest && e.target.closest('#wc'); if (!s) return;
  const w = S.weights.slice(-60), r = s.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * 340, a = dayNo(w[0].d), b = Math.max(dayNo(w[w.length - 1].d), a + 1);
  const X = p => 34 + (dayNo(p.d) - a) / (b - a) * 262, n = w.reduce((m, p) => Math.abs(X(p) - px) < Math.abs(X(m) - px) ? p : m);
  const c = $('#wx'); c.setAttribute('x1', X(n)); c.setAttribute('x2', X(n)); c.setAttribute('visibility', 'visible'); $('#wt').textContent = `${short(n.d)}: ${n.kg}kg`;
}

if (S.active) tab = 'work';
render();
if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
