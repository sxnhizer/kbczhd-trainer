'use strict';
const L = 'АБВГД', BLOCK = 20, ROUND = 20;
const WAIT = [0, 10 * 60e3, 864e5, 3 * 864e5, 7 * 864e5]; // интервалы повторения по «коробкам»
const TAIL = /\s(на объекте|по регламенту|на железной дороге|в OT-среде|при эксплуатации|в цифровой инфраструктуре|для технологической системы|на критическом объекте|в рабочем режиме|при штатной работе)/g;
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const store = (s, k, v) => { try { if (v === undefined) return s.getItem(k); if (v === null) s.removeItem(k); else s.setItem(k, v); } catch (e) { return null; } };
const json = k => { try { return JSON.parse(store(localStorage, k) || '{}'); } catch (e) { return {}; } };

let Q = [], codeNo = 0, keyId = null, watch = null, callTimer = null, veiled = true, page = 0, confirmReset = false;
const P = Object.assign({ theme: 'auto', skin: 'aurora', mode: 'test', n: 5, hints: 1, hl: 1, rand: 0, size: 25, block: 'all' }, json('kbc-prefs'));
let S = Object.assign({ st: {}, box: {}, runs: {} }, json('kbc-prog'));
const savePrefs = () => store(localStorage, 'kbc-prefs', JSON.stringify(P));
const save = () => store(localStorage, 'kbc-prog', JSON.stringify(S));

/* ---------- выделение ---------- */
function mark(text, key) {
  const i = key ? text.toLowerCase().indexOf(key.toLowerCase()) : -1;
  if (i < 0) return esc(text);
  return esc(text.slice(0, i)) + '<mark>' + esc(text.slice(i, i + key.length)) + '</mark>' + esc(text.slice(i + key.length));
}
const dimTails = html => html.replace(TAIL, ' <span class="tail">$1</span>');

/* ---------- наборы вопросов ---------- */
function blockIds() {
  if (P.block === 'all') return Q.map((_, i) => i);
  const from = +P.block * BLOCK;
  return Q.map((_, i) => i).slice(from, from + BLOCK);
}
const runKey = () => P.mode === 'test' ? `test:${P.block}:${P.rand}` : P.mode === 'exam' ? `exam:${P.size}` : P.mode;
function newRun() {
  let ids;
  if (P.mode === 'test') ids = P.rand ? shuffle(blockIds()) : blockIds();
  else if (P.mode === 'wrong') ids = shuffle(Q.map((_, i) => i).filter(i => S.st[i] === 'bad'));
  else if (P.mode === 'exam') ids = shuffle(Q.map((_, i) => i)).slice(0, P.size);
  else { // умное повторение: сначала то, что пора повторить, потом новые
    const now = Date.now(), all = Q.map((_, i) => i);
    const due = all.filter(i => S.box[i] && S.box[i][1] <= now).sort((a, b) => S.box[a][1] - S.box[b][1]);
    ids = due.concat(all.filter(i => !S.box[i])).slice(0, ROUND);
  }
  return { ids, pos: 0, seen: ids.map(() => null), at: Date.now() };
}
function run() {
  const k = runKey();
  if (!S.runs[k]) S.runs[k] = newRun();
  return S.runs[k];
}
const restart = () => { delete S.runs[runKey()]; show(); };

/* ---------- отрисовка ---------- */
function pressed() {
  document.querySelectorAll('[data-skin]:not(html)').forEach(b => b.setAttribute('aria-pressed', b.dataset.skin === P.skin));
  document.querySelectorAll('[data-theme-set]').forEach(b => b.setAttribute('aria-pressed', b.dataset.themeSet === P.theme));
  document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === P.mode));
  document.querySelectorAll('[data-set]').forEach(b => b.setAttribute('aria-pressed', String(P[b.dataset.set]) === b.dataset.v));
  document.querySelectorAll('[data-for]').forEach(e => e.hidden = !e.dataset.for.split(' ').includes(P.mode));
  $('block').value = P.block;
}
function stats() {
  const v = Object.values(S.st), ok = v.filter(x => x === 'ok').length;
  $('sDone').textContent = v.length + ' / ' + Q.length;
  $('sAcc').textContent = v.length ? Math.round(ok / v.length * 100) + '%' : '—';
  $('sLearned').textContent = Object.values(S.box).filter(b => b[0] >= 3).length;
}
function grid() {
  const r = ['test', 'review', 'wrong'].includes(P.mode) ? S.runs[runKey()] : null, cur = r ? r.ids[r.pos] : -1;
  $('grid').innerHTML = Q.map((_, i) => `<button class="${S.st[i] || ''}${i === cur ? ' cur' : ''}" data-i="${i}" title="Вопрос ${i + 1}">${i + 1}</button>`).join('');
}
function show() {
  closeCall();
  pressed();
  if (P.mode === 'learn') learn();
  else if (P.mode === 'tips') tips();
  else question();
  stats(); grid(); save();
}
function question() {
  const c = $('card'), r = run(), exam = P.mode === 'exam';
  if (!r.ids.length) {
    c.innerHTML = `<p class="empty">${P.mode === 'wrong' ? 'Ошибок пока нет. Сюда попадут вопросы, где ты ошибся.' : 'На сегодня всё повторено. Возвращайся позже или реши тест.'}</p>
    <div class="nav" style="justify-content:center"><button class="btn primary" data-go="test">К тесту</button></div>`;
    delete S.runs[runKey()];
    return;
  }
  if (r.pos >= r.ids.length) return finish(r);
  const i = r.ids[r.pos], q = Q[i];
  let cell = r.seen[r.pos];
  const count = r.seen[r.pos] && r.seen[r.pos].k !== null ? r.seen[r.pos].s.length : +P.n;
  if (!cell || cell.s.length !== count) {
    const rest = shuffle([1, 2, 3, 4]).slice(0, count - 1);
    cell = r.seen[r.pos] = { s: shuffle([0, ...rest]), k: null, gone: [], hint: false };
  }
  const answered = cell.k !== null, hl = +P.hl;
  const opts = cell.s.map((o, k) => {
    const right = o === 0;
    let html = right && (hl === 2 || (answered && !exam && hl)) ? mark(q.o[o], q.ak) : esc(q.o[o]);
    if (hl === 2) html = dimTails(html);
    let cls = 'opt';
    if (answered && !exam) { if (right) cls += ' ok'; else if (k === cell.k) cls += ' bad'; }
    else if (exam && k === cell.k) cls += ' pick';
    if (cell.gone.includes(k)) cls += ' gone';
    return `<button class="${cls}" data-k="${k}" ${(answered && !exam) || cell.gone.includes(k) ? 'disabled' : ''}><span class="k">${L[k]}</span><span>${html}</span></button>`;
  }).join('');
  const ok = answered && cell.s[cell.k] === 0;
  const helpers = !exam && +P.hints ? `<div class="helpers">
    <button class="btn small" id="hint" ${cell.hint ? 'disabled' : ''}>💡 Подсказка</button>
    <button class="btn small" id="half" ${answered || cell.gone.length ? 'disabled' : ''}>✂️ Убрать половину</button>
    <button class="btn small" id="call" ${answered ? 'disabled' : ''}>📞 Звонок другу</button></div>
    ${cell.hint ? `<div class="hintbox">💡 ${esc(q.h)}</div>` : ''}` : '';
  c.innerHTML = `<div class="qhead"><span class="pill">Вопрос ${i + 1} · ${r.pos + 1} из ${r.ids.length}</span>${exam ? '<span class="pill" id="timer"></span>' : ''}<span class="bar"><i style="width:${Math.round(r.pos / r.ids.length * 100)}%"></i></span></div>
  <p class="q">${hl ? mark(q.q, q.qk) : esc(q.q)}</p>
  <div class="opts">${opts}</div>${helpers}
  <p class="verdict ${answered && !exam ? (ok ? 'ok' : 'bad') : ''}" aria-live="polite">${answered && !exam ? (ok ? 'Верно!' : 'Неверно. Правильный ответ: ' + L[cell.s.indexOf(0)] + '.') + `<small>${esc(q.h)}</small>` : ''}</p>
  <div class="nav"><button class="btn" id="prev" ${r.pos ? '' : 'disabled'}>← Назад</button>
  ${exam ? '<button class="btn" id="end">Завершить</button>' : '<button class="btn" id="again">Начать заново</button>'}
  <button class="btn primary" id="next">${answered || exam ? 'Дальше →' : 'Пропустить →'}</button></div>
  <p class="note">Клавиши: 1–${cell.s.length} — ответ, Enter или → — дальше, ← — назад, H — подсказка.</p>`;
  tick();
}
function tick() {
  const t = $('timer'), r = S.runs[runKey()];
  if (!t || !r) return;
  const s = Math.floor((Date.now() - r.at) / 1000);
  t.textContent = '⏱ ' + String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}
setInterval(tick, 1000);

function record(i, ok, hinted) {
  S.st[i] = ok ? 'ok' : 'bad';
  const level = ok ? Math.min((S.box[i] ? S.box[i][0] : 0) + (hinted ? 0 : 1), 4) : 0;
  S.box[i] = [level, Date.now() + WAIT[level]];
}
function pick(k) {
  const r = S.runs[runKey()];
  if (!r || r.pos >= r.ids.length) return;
  const cell = r.seen[r.pos], exam = P.mode === 'exam';
  if (!cell || k >= cell.s.length || cell.gone.includes(k) || (cell.k !== null && !exam)) return;
  cell.k = k;
  if (!exam) {
    const i = r.ids[r.pos], ok = cell.s[k] === 0;
    record(i, ok, cell.hint || cell.gone.length > 0);
    // ошибся — вопрос вернётся через несколько штук
    if (!ok && !r.ids.slice(r.pos + 1).includes(i)) {
      const at = Math.min(r.pos + 6, r.ids.length);
      r.ids.splice(at, 0, i); r.seen.splice(at, 0, null);
    }
  }
  show();
}
function finish(r) {
  const exam = P.mode === 'exam';
  let ids, miss;
  if (exam) {
    ids = r.ids;
    miss = ids.filter((i, p) => !(r.seen[p] && r.seen[p].k !== null && r.seen[p].s[r.seen[p].k] === 0));
    if (!r.done) { ids.forEach((i, p) => { if (r.seen[p] && r.seen[p].k !== null) record(i, r.seen[p].s[r.seen[p].k] === 0); }); r.done = true; }
  } else {
    ids = [...new Set(r.ids)];
    miss = ids.filter(i => S.st[i] === 'bad');
  }
  const good = ids.length - miss.length, pct = Math.round(good / ids.length * 100);
  $('card').innerHTML = `<div class="result"><div class="big ${pct >= 70 ? '' : 'low'}">${good} / ${ids.length}</div>
  <p>${pct}% · ${pct >= 90 ? 'отлично, ты готов!' : pct >= 70 ? 'хорошо, добей ошибки' : 'ещё повтори — с каждым кругом будет легче'}</p>
  <div class="nav" style="justify-content:center"><button class="btn primary" id="again">Ещё раз</button>${miss.length ? '<button class="btn" data-go="wrong">Работа над ошибками</button>' : ''}</div></div>
  ${miss.length ? `<div class="list">${miss.map(i => `<div>${i + 1}. ${mark(Q[i].q, Q[i].qk)}<br><b>${mark(Q[i].o[0], Q[i].ak)}</b></div>`).join('')}</div>` : ''}`;
}

function learn() {
  const ids = blockIds(), pages = Math.ceil(ids.length / BLOCK);
  page = Math.min(page, pages - 1);
  const part = ids.slice(page * BLOCK, (page + 1) * BLOCK);
  $('card').innerHTML = `<div class="qhead"><span class="pill">Вопросы ${part[0] + 1}–${part[part.length - 1] + 1}</span>
  <button class="btn small" id="veil">${veiled ? 'Показать все ответы' : 'Спрятать ответы'}</button></div>
  <p class="note">Сначала вспомни ответ сам, потом открывай. Так запоминается намного лучше, чем простым чтением.</p>
  <div class="study">${part.map(i => `<div class="item" id="q${i}"><h3><span>${i + 1}.</span>${mark(Q[i].q, Q[i].qk)}</h3>
  ${veiled ? `<button class="veil" data-open="${i}">Вспомни и нажми</button>` : answerHtml(i)}</div>`).join('')}</div>
  ${pages > 1 ? `<div class="nav"><button class="btn" data-page="${page - 1}" ${page ? '' : 'disabled'}>← Назад</button><span class="pill">${page + 1} / ${pages}</span><button class="btn primary" data-page="${page + 1}" ${page < pages - 1 ? '' : 'disabled'}>Дальше →</button></div>` : ''}`;
}
const answerHtml = i => `<div class="a">✓ ${mark(Q[i].o[0], Q[i].ak)}</div>${+P.hints ? `<div class="h">💡 ${esc(Q[i].h)}</div>` : ''}`;

function tips() {
  const count = re => { let right = 0, all = 0; Q.forEach(q => q.o.forEach((o, k) => { if (re.test(o)) { all++; if (!k) right++; } })); return [right, all]; };
  const tail = new RegExp(TAIL.source);
  const bad = [
    ['Начинается с «Чтобы…» или «Для…»', /^(Чтобы|Для) /],
    ['Есть «все», «всем», «любой», «любые»', /(^|\s)(все|всех|всем|любой|любые|любого|любым|любыми)(\s|$)/i],
    ['Есть «хвост»: «на объекте», «по регламенту», «на железной дороге», «в OT-среде»…', tail],
    ['Начинается с «Только…»', /^Только /]
  ].map(([t, re]) => { const [r, a] = count(re); return `<tr><td>${t}</td><td class="num">${r} из ${a}</td></tr>`; }).join('');
  const [andR, andA] = count(/ и /);
  $('card').innerHTML = `<div class="tips">
  <h2>Приметы этого теста</h2>
  <p class="note">Посчитано по всем ${Q.length} вопросам файла. Это помогает, когда забыл ответ, но не заменяет знание: на экзамене формулировки могут отличаться.</p>
  <h3>Почти всегда НЕправильный вариант</h3>
  <table><tr><th>Примета</th><th>Сколько раз такой был верным</th></tr>${bad}</table>
  <h3>Чаще всего правильный</h3>
  <table><tr><th>Примета</th><th>Сколько раз такой был верным</th></tr>
  <tr><td>В варианте есть союз «и» (перечисление: «роли <mark>и</mark> действия»)</td><td class="num">${andR} из ${andA}</td></tr></table>
  <p>Порядок действий: вычеркни «Чтобы/Для», «все/любой» и варианты с хвостами → из оставшихся бери тот, что по смыслу отвечает на вопрос спокойно и по делу: защита, проверка, контроль, учёт.</p>
  <h3>Как запоминать, чтобы не вылетело</h3>
  <ol>
  <li><b>Вспоминай, а не перечитывай.</b> В «Учить» сначала ответь в голове, потом открывай.</li>
  <li><b>Растягивай во времени.</b> Три раза по 20 минут в разные дни лучше, чем час подряд. «Умное повторение» само вернёт вопрос через 10 минут, 1, 3 и 7 дней.</li>
  <li><b>Маленькими порциями.</b> Бери блок из 20 вопросов, добей его, потом следующий.</li>
  <li><b>Сразу разбирай ошибку.</b> Прочитай объяснение под ответом, ошибочный вопрос вернётся через несколько штук.</li>
  <li><b>Начни с 3 вариантов, потом переходи на 5.</b> Меньше лишних неверных формулировок в голове на старте.</li>
  <li><b>Перемешивай.</b> Когда блок выучен, включай «Вперемешку» и «Экзамен», чтобы помнить смысл, а не место в списке.</li>
  <li><b>Одного выделения мало.</b> Жирные слова — это крючки, но запоминаются они только когда ты сам пытаешься вспомнить.</li>
  <li><b>Выспись перед экзаменом.</b> Память закрепляется во сне.</li>
  </ol>
  <p class="note">По мотивам: <a href="https://www.aft.org/ae/fall2013/dunlosky" target="_blank" rel="noopener">обзор Данлоски о техниках учёбы</a> и <a href="https://pubmed.ncbi.nlm.nih.gov/18491500/" target="_blank" rel="noopener">исследование о тестах с обратной связью</a>.</p></div>`;
}

/* ---------- звонок другу ---------- */
const CALLS = [
  a => `Алло… ты время видел?! Ладно. Мы это на паре разбирали. Там было что-то про «${a}». Всё, я сплю.`,
  a => `О, КБЦЖД! Шпора осталась… под чипсами… вот: «${a}». Никому не говори, что это от меня.`,
  a => `Брат, я в поезде, связь плохая… «${a}»… слышишь? «${a}». Всё, тоннель.`,
  a => `Я на 80% уверен, что там «${a}». Остальные 20% — паника и пельмени на плите.`,
  a => `Староста в чат кидала: «${a}». А старосте я верю больше, чем себе.`,
  a => `Ты мне должен шаурму. В конспекте жирно обведено «${a}», а рядом котик.`
];
function callFriend() {
  const r = S.runs[runKey()], q = Q[r.ids[r.pos]];
  r.seen[r.pos].hint = true;
  const line = CALLS[Math.floor(Math.random() * CALLS.length)](q.ak);
  show();
  const m = document.createElement('div');
  m.className = 'modal'; m.id = 'modal';
  m.innerHTML = `<div class="sheet" role="dialog" aria-label="Звонок другу"><img src="friend.gif" alt="Сонный друг берёт трубку"><p><b id="ring">Звоним другу…</b></p><p class="say" id="say"></p><button class="btn primary" id="hang" style="width:100%">Положить трубку</button></div>`;
  document.body.appendChild(m);
  let n = 0;
  callTimer = setTimeout(() => {
    $('ring').textContent = 'Друг на связи';
    callTimer = setInterval(() => { $('say').textContent = line.slice(0, ++n); if (n >= line.length) clearInterval(callTimer); }, 22);
  }, 1800);
}
function closeCall() { clearTimeout(callTimer); clearInterval(callTimer); const m = $('modal'); if (m) m.remove(); }

/* ---------- действия ---------- */
function go(mode) { P.mode = mode; page = 0; veiled = true; if (mode === 'wrong') delete S.runs.wrong; savePrefs(); show(); }
function jump(i) {
  P.mode = 'test'; P.block = 'all'; P.rand = 0; savePrefs();
  const r = run(), at = r.ids.indexOf(i);
  if (at >= 0) r.pos = at;
  show();
  $('card').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function step(d) {
  const r = S.runs[runKey()];
  if (!r) return;
  r.pos = Math.max(0, Math.min(r.ids.length, r.pos + d));
  show();
}
function act(t) {
  const d = t.dataset, id = t.id;
  if (d.skin) { P.skin = d.skin; document.documentElement.dataset.skin = d.skin; savePrefs(); pressed(); return; }
  if (d.themeSet) { P.theme = d.themeSet; document.documentElement.dataset.theme = d.themeSet; savePrefs(); pressed(); return; }
  if (!Q.length) return;
  if (d.mode || d.go) go(d.mode || d.go);
  else if (d.set) { P[d.set] = d.set === 'block' ? d.v : +d.v; savePrefs(); show(); }
  else if (d.k !== undefined) pick(+d.k);
  else if (id === 'next') step(1);
  else if (id === 'prev') step(-1);
  else if (id === 'again') { restart(); }
  else if (id === 'end') { const r = run(); r.pos = r.ids.length; show(); }
  else if (id === 'hint') { run().seen[run().pos].hint = true; show(); }
  else if (id === 'half') {
    const r = run(), cell = r.seen[r.pos];
    cell.gone = shuffle(cell.s.map((o, k) => o ? k : -1).filter(k => k >= 0)).slice(0, Math.floor(cell.s.length / 2));
    show();
  }
  else if (id === 'call') callFriend();
  else if (id === 'hang') closeCall();
  else if (id === 'veil') { veiled = !veiled; show(); }
  else if (d.open !== undefined) t.outerHTML = answerHtml(+d.open);
  else if (d.page !== undefined) { page = +d.page; show(); $('card').scrollIntoView(); }
  else if (d.i !== undefined) jump(+d.i);
  else if (id === 'logout') logout();
  else if (id === 'reset') {
    if (!confirmReset) { confirmReset = true; t.textContent = 'Точно сбросить? Нажми ещё раз'; setTimeout(() => { confirmReset = false; t.textContent = 'Сбросить прогресс'; }, 3000); return; }
    confirmReset = false; t.textContent = 'Сбросить прогресс';
    S = { st: {}, box: {}, runs: {} }; show();
  }
}
document.addEventListener('click', e => {
  if (e.target.id === 'modal') return closeCall();
  const t = e.target.closest('button');
  if (t && t.getAttribute('type') !== 'submit') act(t);
});
$('block').addEventListener('change', e => { P.block = e.target.value; page = 0; savePrefs(); show(); });
$('search').addEventListener('input', e => {
  const s = e.target.value.trim().toLowerCase();
  const hits = s.length < 2 ? [] : Q.map((q, i) => i).filter(i => (Q[i].q + ' ' + Q[i].o[0]).toLowerCase().includes(s)).slice(0, 8);
  $('found').innerHTML = s.length < 2 ? '' : hits.length ? hits.map(i => `<button data-i="${i}">${i + 1}. ${esc(Q[i].q)}<br><b>${esc(Q[i].o[0])}</b></button>`).join('') : '<div>Ничего не найдено</div>';
});
document.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || ['INPUT', 'SELECT'].includes(e.target.tagName)) return;
  if ($('modal')) { if (e.key === 'Escape') closeCall(); return; }
  if (!Q.length || P.mode === 'learn' || P.mode === 'tips') return;
  const n = '12345'.indexOf(e.key), letter = L.indexOf(e.key.toUpperCase()), k = n >= 0 ? n : letter;
  if (k >= 0) return pick(k);
  if (e.key === 'ArrowRight' || (e.key === 'Enter' && e.target.tagName !== 'BUTTON')) { if ($('next')) step(1); }
  else if (e.key === 'ArrowLeft' && $('prev')) step(-1);
  else if ('hHрР'.includes(e.key) && $('hint') && !$('hint').disabled) act($('hint'));
});

/* ---------- вход ---------- */
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const toB64 = u => btoa(String.fromCharCode(...u));
const fetchJson = async f => { const r = await fetch(f + '?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) throw new Error('net'); return r.json(); };
const aes = async (raw, box) => new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(box.iv) }, await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']), b64(box.ct)));
const keyIdOf = async bits => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bits))].map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 24);
async function derive(code, keys) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(code.toUpperCase().replace(/[^A-Z0-9]/g, '')), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: b64(keys.salt), iterations: keys.it, hash: 'SHA-256' }, base, 256));
}
function track(path, title, tries = 0) {
  try {
    if (window.goatcounter && window.goatcounter.count) window.goatcounter.count({ path, title, event: true });
    else if (tries < 10) setTimeout(() => track(path, title, tries + 1), 1000);
  } catch (e) { }
}
function device() {
  let id = store(localStorage, 'kbc-dev');
  if (!id) { id = Math.random().toString(36).slice(2, 8); store(localStorage, 'kbc-dev', id); }
  const u = navigator.userAgent;
  const os = /iPhone|iPad/.test(u) ? 'iOS' : /Android/.test(u) ? 'Android' : /Windows/.test(u) ? 'Windows' : /Mac/.test(u) ? 'Mac' : 'другое';
  return { id, os };
}
const forget = () => { store(localStorage, 'kbc-key', null); store(sessionStorage, 'kbc-key', null); };
function gate(msg) {
  clearInterval(watch); closeCall(); Q = []; keyId = null;
  document.body.className = 'locked';
  $('grid').innerHTML = ''; $('found').innerHTML = '';
  $('card').innerHTML = `<form class="gate" id="gate">
  <div class="lock"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg></div>
  <p class="q" style="margin:0">Вход по личному паролю</p>
  <input class="input" id="pw" autocomplete="current-password" autocapitalize="characters" spellcheck="false" placeholder="KBC-XXXX-XXXX" required aria-label="Пароль">
  <label class="check"><input type="checkbox" id="remember" checked> Запомнить меня</label>
  <button class="btn primary" id="go" type="submit">Войти</button>
  <p class="verdict bad" role="alert">${esc(msg || '')}</p>
  <p class="note">Пароль личный: не передавай его. Входы записываются (номер пароля и устройство).</p></form>`;
  $('pw').focus();
}
async function open(bits, keys) {
  const id = await keyIdOf(bits), entry = keys.keys.find(k => k.id === id);
  if (!entry) return 'Неверный пароль';
  if (entry.off) return 'Этот пароль заблокирован. Напиши тому, кто его выдал.';
  const master = await aes(bits, entry);
  Q = JSON.parse(new TextDecoder().decode(await aes(master, await fetchJson('data.enc.json'))));
  codeNo = entry.n; keyId = id;
  document.body.className = 'app';
  $('block').innerHTML = '<option value="all">Все 200</option>' + Array.from({ length: Math.ceil(Q.length / BLOCK) }, (_, b) => `<option value="${b}">${b * BLOCK + 1}–${Math.min(Q.length, (b + 1) * BLOCK)}</option>`).join('');
  show();
  const d = device();
  track(`kbc/device/${codeNo}/${d.id}`, `Пароль №${codeNo} · ${d.os} · ${d.id}`);
  clearInterval(watch); watch = setInterval(check, 60000);
  return '';
}
async function check() {
  if (!keyId) return;
  try {
    const entry = (await fetchJson('keys.json')).keys.find(k => k.id === keyId);
    if (!entry || entry.off) { forget(); gate('Доступ по этому паролю закрыт.'); }
  } catch (e) { }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
function logout() { forget(); gate(); }
document.addEventListener('submit', async e => {
  e.preventDefault();
  if (e.target.id !== 'gate') return;
  const btn = $('go'), remember = $('remember').checked;
  btn.disabled = true; btn.textContent = 'Проверяю…';
  try {
    const keys = await fetchJson('keys.json'), bits = await derive($('pw').value, keys);
    const err = await open(bits, keys);
    if (err) return gate(err);
    forget();
    store(remember ? localStorage : sessionStorage, 'kbc-key', toB64(bits));
    track('kbc/login/' + codeNo, 'Вход по паролю №' + codeNo);
  } catch (x) { console.error(x); gate('Не получилось загрузить. Проверь интернет и попробуй ещё раз.'); }
});
(async () => {
  document.body.className = 'locked';
  const saved = store(sessionStorage, 'kbc-key') || store(localStorage, 'kbc-key');
  if (!saved) { gate(); pressed(); return; }
  try {
    const err = await open(b64(saved), await fetchJson('keys.json'));
    if (err) { forget(); gate(err); }
  } catch (x) { console.error(x); gate('Не получилось загрузить. Проверь интернет и обнови страницу.'); }
  pressed();
})();
