/* app.js — the three screens. Everything lives in localStorage and the
   sentence bank ships with the app, so every screen works with the aeroplane
   mode on and nothing is ever fetched. */

import {
  CASES, GENDERS, PATTERN_KEYS, PATTERN_LABEL, CASE_LABEL, CASE_SHORT, GENDER_LABEL,
} from './data.js';
import {
  store, rebuildState, generateSession, check, applyAttempt, posteriorMean,
  gridData, topicData, mistakes, buildItem, itemByNum,
  SESSION_LENGTH, ITEMS, CELL_OF, TOPIC_OF,
} from './engine.js';
import { ENTRIES, LOOKUP, POS } from './glossary.js';

const $ = id => document.getElementById(id);

/* Shown in Settings so you can tell at a glance which build is deployed — an
   installed PWA can serve a cached older one. Keep in step with sw.js. */
const APP_VERSION = 'v10';

const app = {
  attempts: store.loadAttempts(),
  settings: store.loadSettings(),
  state: null,
  items: [],
  i: 0,
  answered: false,
  shownAt: 0,
  right: 0,            // sentences with every blank right
  blanksRight: 0,
  blanksTotal: 0,
  inputs: [],
  meanBefore: new Map(),
};
app.state = rebuildState(app.attempts);

const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

/* ===========================================================================
 * Tap a word, get its meaning.
 *
 * The glossary ships with the app, so this works offline like everything
 * else. A word with no entry is left as plain text rather than offered as a
 * dead target.
 * ======================================================================== */
// \w is ASCII even under /u, so match letters explicitly or German words
// break apart at every umlaut.
const WORD_RE = /(\p{L}+(?:[-'’]\p{L}+)*)/u;
const POS_LABEL = { noun: 'noun', adj: 'adjective', verb: 'verb', det: 'determiner', word: '' };

function lookupWord(w) {
  let i = LOOKUP[w];                       // capitalised keys first, so that
  if (i === undefined) i = LOOKUP[w.toLowerCase()];   // "Kranken" beats "kranken"
  return i === undefined ? null : ENTRIES[i];
}

function wordNode(text) {
  if (!lookupWord(text)) return document.createTextNode(text);
  const s = document.createElement('span');
  s.className = 'w';
  s.textContent = text;
  return s;
}

/** Wrap every glossed word inside `root` in a tappable span. */
function makeTappable(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const texts = [];
  while (walker.nextNode()) texts.push(walker.currentNode);
  for (const node of texts) {
    if (node.parentElement && node.parentElement.closest('.w, .hint')) continue;
    const parts = node.nodeValue.split(WORD_RE);
    if (parts.length < 2) continue;
    const frag = document.createDocumentFragment();
    parts.forEach((s, i) => {
      if (!s) return;
      frag.appendChild(i % 2 ? wordNode(s) : document.createTextNode(s));
    });
    node.parentNode.replaceChild(frag, node);
  }
}

let glossFor = null;
function hideGloss() {
  $('gloss').hidden = true;
  if (glossFor) glossFor.classList.remove('on');
  glossFor = null;
}

function showGloss(span) {
  if (glossFor === span) { hideGloss(); return; }
  const e = lookupWord(span.textContent);
  if (!e) { hideGloss(); return; }
  hideGloss();
  glossFor = span;
  span.classList.add('on');

  const box = $('gloss');
  $('gloss-form').textContent = e[0];
  $('gloss-pos').textContent = POS_LABEL[POS[e[2]]] || '';
  $('gloss-en').textContent = e[1];
  box.hidden = false;

  // Anchored under the word, clamped to the viewport on a narrow screen.
  const r = span.getBoundingClientRect();
  const w = box.offsetWidth;
  let left = r.left + r.width / 2 - w / 2;
  left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
  let top = r.bottom + 8;
  if (top + box.offsetHeight > window.innerHeight - 8) top = r.top - box.offsetHeight - 8;
  box.style.left = `${Math.round(left)}px`;
  box.style.top = `${Math.round(Math.max(8, top))}px`;
}

document.addEventListener('click', e => {
  const w = e.target.closest ? e.target.closest('.w') : null;
  if (w) { showGloss(w); return; }
  if (!e.target.closest('#gloss')) hideGloss();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') hideGloss(); });
window.addEventListener('scroll', hideGloss, true);
window.addEventListener('resize', hideGloss);

/* ===========================================================================
 * Practice
 *
 * A sentence has one blank per adjective whose ending the grammar decides,
 * and they rarely share an answer: "mit einem gut___ Wein" and "für sein___
 * alt___ Freunde" sit in different cells. So every blank is its own input and
 * its own line in the log.
 * ======================================================================== */
function inputFor(k) {
  // Inputs are reused across sentences: moving one keeps the focus, and on a
  // phone that keeps the keyboard up.
  if (!app.inputs[k]) {
    const el = document.createElement('input');
    el.className = 'blank';
    el.type = 'text';
    el.maxLength = 4;
    Object.assign(el, {
      inputMode: 'latin', autocomplete: 'off', autocapitalize: 'off', spellcheck: false,
    });
    el.setAttribute('autocorrect', 'off');
    el.setAttribute('enterkeyhint', 'next');
    el.addEventListener('keydown', onBlankKey);
    app.inputs[k] = el;
  }
  const el = app.inputs[k];
  el.dataset.bi = String(k);
  el.setAttribute('aria-label', `ending ${k + 1}`);
  return el;
}

function activeInputs() {
  return app.inputs.slice(0, app.items[app.i].blanks.length);
}

function onBlankKey(e) {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  e.stopPropagation();          // the last Enter must not also restart a session
  if (app.answered) { advance(); return; }
  const live = activeInputs();
  const empty = live.find(el => !el.value.trim());
  if (empty && empty !== e.target) { empty.focus(); return; }
  const next = live[Number(e.target.dataset.bi) + 1];
  if (next && !next.value.trim()) { next.focus(); return; }
  if (empty) { empty.focus(); return; }
  submit();
}

function startSession() {
  app.meanBefore = new Map(CELL_OF.map((c, i) => [i, posteriorMean(app.state.cells[i])]));
  app.items = generateSession(app.state, app.attempts, SESSION_LENGTH, Math.random);
  app.i = 0;
  app.right = 0;
  app.blanksRight = 0;
  app.blanksTotal = 0;
  $('summary').hidden = true;
  $('question').hidden = false;
  showItem();
}

/** One text piece: an optional gender hint after its first word, and an
    optional blank glued to its last word so the two never split a line. */
function renderPart(box, text, hint, blank) {
  const emit = s => { if (s) box.appendChild(document.createTextNode(s)); };
  let rest = text;
  if (hint) {
    const m = text.match(/^(\s*\S+?)([.,;:!?]*)(\s[\s\S]*|$)/);
    if (m) {
      emit(m[1] + m[2]);
      const h = document.createElement('span');
      h.className = 'hint';
      h.textContent = `(${hint})`;
      box.appendChild(h);
      rest = m[3];
    }
  }
  if (!blank) { emit(rest); return; }
  const cut = rest.lastIndexOf(' ') + 1;
  emit(rest.slice(0, cut));
  const nb = document.createElement('span');
  nb.className = 'nobreak';
  nb.appendChild(document.createTextNode(rest.slice(cut)));
  nb.appendChild(blank);
  box.appendChild(nb);
}

function showItem() {
  const it = app.items[app.i];
  app.answered = false;

  const box = $('sentence');
  box.textContent = '';
  for (let k = 0; k <= it.blanks.length; k++) {
    const prev = k > 0 ? it.blanks[k - 1] : null;
    const hint = prev && app.settings.hints ? prev.hint : null;
    if (prev) prev.hint_shown = hint ? 1 : 0;
    let blank = null;
    if (k < it.blanks.length) {
      blank = inputFor(k);
      blank.value = '';
      blank.readOnly = false;
      blank.className = 'blank';
    }
    renderPart(box, it.parts[k], hint, blank);
  }
  makeTappable(box);
  hideGloss();

  $('tag').hidden = true;
  $('feedback').hidden = true;
  $('advance').textContent = 'Check';
  $('advance').disabled = false;

  $('counter').textContent = `${app.i + 1} of ${app.items.length}`
    + (it.blanks.length > 1 ? ` · ${it.blanks.length} endings` : '');
  $('progress-bar').style.width = `${(app.i / app.items.length) * 100}%`;

  app.inputs[0].focus();
  app.shownAt = performance.now();
}

function submit() {
  const it = app.items[app.i];
  const ms = Math.round(performance.now() - app.shownAt);
  const ts = new Date().toISOString();
  const live = activeInputs();
  let allRight = true;
  const wrongCells = [];

  it.blanks.forEach((b, k) => {
    const el = live[k];
    const res = check(el.value, b.expected);
    b.result = res;
    app.attempts.push({
      ts, num: it.num, bi: k, cell: b.cell_idx, topic: b.topic_idx,
      expected: b.expected, given: String(el.value), correct: res.correct ? 1 : 0,
      hint_shown: b.hint_shown, ms, error_kind: res.error_kind,
    });
    // empty and junk are recorded but never become evidence about a cell.
    if (res.error_kind !== 'empty' && res.error_kind !== 'junk') {
      applyAttempt(app.state, b.cell_idx, b.topic_idx, res.correct, ts);
    }
    el.readOnly = true;
    el.className = 'blank ' + (res.correct ? 'right' : 'wrong');
    if (res.correct) app.blanksRight++;
    else { allRight = false; wrongCells.push(b); }
    app.blanksTotal++;
  });
  store.saveAttempts(app.attempts);
  if (allRight) app.right++;

  app.answered = true;
  const n = it.blanks.length;
  const got = n - wrongCells.length;
  $('verdict').textContent = allRight
    ? (n > 1 ? `All ${n} right` : 'Right')
    : n > 1 ? `${got} of ${n} right`
    : wrongCells[0].result.error_kind === 'empty' ? 'Nothing typed — not counted'
    : wrongCells[0].result.error_kind === 'junk' ? 'Not one of the five endings — not counted'
    : 'Not this one';

  $('solution').innerHTML = allRight ? '' : solutionHtml(it);
  $('explanation').innerHTML = allRight ? '' : explainHtml(wrongCells);
  if (!allRight) makeTappable($('solution'));

  const named = [];
  for (const b of it.blanks) {
    const label = `-${b.expected} ${b.cell.name}`;
    if (!named.includes(label)) named.push(label);
  }
  $('tag').textContent = named.join('  ·  ');
  $('tag').hidden = false;
  $('source').textContent = `${it.section[0]} · ${it.section[1]} · sentence ${it.num}`;
  $('feedback').hidden = false;

  const btn = $('advance');
  btn.textContent = app.i + 1 < app.items.length ? 'Next' : 'See results';
  // A fast double-tap on "Check" must not skip straight past the explanation.
  btn.disabled = true;
  setTimeout(() => { btn.disabled = false; }, 350);

  renderGrid();
  renderMistakes();
}

/** The sentence with every ending put back, the missed ones marked. */
function solutionHtml(it, markIndex = null) {
  let out = '';
  it.parts.forEach((p, k) => {
    out += esc(p);
    const b = it.blanks[k];
    if (!b) return;
    const missed = markIndex === null
      ? (b.result ? !b.result.correct : false)
      : k === markIndex;
    out += `<b class="${missed ? 'missed' : 'got'}">${esc(b.expected)}</b>`;
  });
  return out;
}

function explainHtml(wrong) {
  const seen = new Set();
  const out = [];
  for (const b of wrong) {
    if (seen.has(b.cell.key)) continue;
    seen.add(b.cell.key);
    const name = b.cell.name.endsWith('.') ? b.cell.name : b.cell.name + '.';
    out.push(`<span class="why"><em>-${esc(b.expected)}, ${esc(name)}</em> ${esc(b.cell.explanation)}</span>`);
    if (out.length === 2) break;
  }
  return out.join('');
}

function advance() {
  app.i++;
  if (app.i < app.items.length) { showItem(); return; }
  finishSession();
}

function finishSession() {
  $('progress-bar').style.width = '100%';
  $('counter').textContent = 'done';
  $('question').hidden = true;
  $('summary').hidden = false;
  $('score').textContent = `${app.blanksRight} of ${app.blanksTotal} endings right`;

  const moved = CELL_OF
    .map((c, i) => ({ c, d: posteriorMean(app.state.cells[i]) - (app.meanBefore.get(i) ?? 0) }))
    .filter(x => Math.abs(x.d) > 0.004)
    .sort((a, b) => Math.abs(b.d) - Math.abs(a.d))
    .slice(0, 2);

  $('moved').textContent =
    `${app.right} of ${app.items.length} sentences had every ending right. `
    + (moved.length
      ? 'Moved most: ' + moved.map(x =>
          `${x.c.name} ${x.d > 0 ? '↑' : '↓'}${Math.abs(Math.round(x.d * 100))}`).join(', ')
      : 'No cell moved much.');
  $('again').focus();
}

/* ===========================================================================
 * Progress — the three declension tables, then the categories.
 * ======================================================================== */
const darkMode = window.matchMedia('(prefers-color-scheme: dark)');

/* Hue carries the posterior mean, strength carries the evidence: a cell you
   have answered twice is visibly paler than one you have answered thirty
   times at the same accuracy. */
function shade(mean, n) {
  if (!n) return 'var(--panel)';
  const hue = 6 + 139 * Math.max(0, Math.min(1, mean));
  const conf = Math.min(1, n / 10);
  const sat = Math.round(34 + 30 * conf);
  const lum = darkMode.matches ? 38 : 60;
  const mix = Math.round(52 + 44 * conf);
  return `color-mix(in srgb, hsl(${hue} ${sat}% ${lum}%) ${mix}%, var(--panel))`;
}
darkMode.addEventListener('change', () => renderGrid());

function renderGrid() {
  const byKey = new Map(gridData(app.state, app.attempts).map(d => [d.cell.key, d]));
  const out = [];

  for (const p of PATTERN_KEYS) {
    out.push(`<div class="table-block"><h3>${PATTERN_LABEL[p].name}</h3>
      <p class="after">${esc(PATTERN_LABEL[p].after)}</p>
      <table class="grid"><thead><tr><th class="row-head"></th>
      <th>Masc.</th><th>Fem.</th><th>Neut.</th><th>Plural</th></tr></thead><tbody>`);
    for (const k of CASES) {
      out.push(`<tr><th class="row-head">${CASE_SHORT[k]}</th>`);
      for (const g of GENDERS) {
        const d = byKey.get(`${p}|${k}|${g}`);
        const pct = d.n ? Math.round(d.mean * 100) + '%' : '—';
        out.push(`<td><div class="cell" style="background:${shade(d.mean, d.n)}"
            title="${esc(d.cell.name)} · ${pct} · ${d.n} answered · ${d.available} blanks in the bank">
            <span class="end">-${d.cell.ending}</span>
            <span class="n">${d.n ? pct + ' · ' + d.n : '·'}</span></div></td>`);
      }
      out.push('</tr>');
    }
    out.push('</tbody></table></div>');
  }
  $('grids').innerHTML = out.join('');

  const rows = topicData(app.state, app.attempts)
    .map(d => {
      const pct = Math.round(d.mean * 100);
      // An untried category has no evidence either way, so it gets no bar
      // rather than the half-full one a fresh posterior would draw.
      const w = d.n ? pct : 0;
      return `<tr>
        <th>${esc(d.topic.name)}<small>${esc(d.topic.detail)}</small></th>
        <td class="bar" title="${d.available} blanks in the bank"><span class="track"><span
            style="width:${w}%;background:${shade(d.mean, d.n)}"></span></span></td>
        <td class="pct">${d.n ? pct + '%' : '—'}</td>
        <td class="num">${d.n}</td></tr>`;
    }).join('');
  $('topics').innerHTML = `<table class="topics"><tbody>${rows}</tbody></table>`;
}

/* ===========================================================================
 * Mistakes
 * ======================================================================== */
function renderMistakes() {
  const rows = mistakes(app.attempts, 50);
  if (!rows.length) {
    $('mistakes').innerHTML = '<p class="empty">Nothing wrong yet.</p>';
    return;
  }
  const body = rows.map(r => `<tr>
      <td class="sent">${r.item ? solutionHtml(r.item, r.bi ?? 0) : '—'}</td>
      <td class="given">${esc(r.given) || '—'} → ${esc(r.expected)}</td>
      <td class="cellname">${r.cell ? esc(r.cell.name) : ''}</td>
      <td class="when">${when(r.ts)}</td></tr>`).join('');
  $('mistakes').innerHTML = `<table class="mistakes"><thead><tr>
    <th>Sentence</th><th>You / right</th><th>Cell</th><th>When</th>
    </tr></thead><tbody>${body}</tbody></table>`;
  for (const td of $('mistakes').querySelectorAll('td.sent')) makeTappable(td);
}

function when(ts) {
  const d = new Date(ts), now = new Date();
  return d.toDateString() === now.toDateString()
    ? d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/* ===========================================================================
 * Navigation, settings, install
 * ======================================================================== */
function show(screen) {
  for (const el of document.querySelectorAll('.screen')) el.classList.remove('active');
  $(`screen-${screen}`).classList.add('active');
  for (const t of document.querySelectorAll('.tab'))
    t.setAttribute('aria-selected', String(t.dataset.screen === screen));
  if (screen === 'practice' && !app.answered && $('summary').hidden) app.inputs[0]?.focus();
}

for (const t of document.querySelectorAll('.tab')) {
  t.addEventListener('click', () => show(t.dataset.screen));
}

// Keep Enter working after a tap elsewhere on the page.
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  if (!$('screen-practice').classList.contains('active')) return;
  if ($('settings').open) return;
  if (app.inputs.includes(document.activeElement)) return;
  if (!$('summary').hidden) { e.preventDefault(); startSession(); return; }
  e.preventDefault();
  if (app.answered) advance(); else submit();
});
$('advance').addEventListener('click', () => {
  if (app.answered) { advance(); return; }
  submit();
});

$('again').addEventListener('click', startSession);

$('settings-open').addEventListener('click', () => {
  $('hints-toggle').checked = !!app.settings.hints;
  const scored = app.attempts.filter(a => a.error_kind !== 'empty' && a.error_kind !== 'junk');
  const days = new Set(app.attempts.map(a => a.ts.slice(0, 10))).size;
  const acc = scored.length
    ? Math.round(100 * scored.filter(a => a.correct).length / scored.length) : 0;
  $('stats').textContent =
    `${scored.length} endings answered over ${days} day${days === 1 ? '' : 's'}, ${acc}% right.`;
  const seen = new Set(app.attempts.map(a => a.num)).size;
  const blanks = ITEMS.reduce((n, r) => n + r[2].length, 0);
  $('bank').textContent =
    `${ITEMS.length.toLocaleString('en')} sentences holding ${blanks.toLocaleString('en')} endings; `
    + `${seen.toLocaleString('en')} sentences seen at least once.`;
  const sw = navigator.serviceWorker?.controller ? 'cached offline' : 'not cached yet';
  $('build').textContent = `Build ${APP_VERSION} — ${sw}.`;
  $('settings').showModal();
});

$('hints-toggle').addEventListener('change', e => {
  app.settings.hints = e.target.checked;
  store.saveSettings(app.settings);
});

$('export').addEventListener('click', () => {
  const blob = new Blob([store.exportAll()], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `adjektivendungen-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

$('import').addEventListener('click', () => $('import-file').click());
$('import-file').addEventListener('change', async e => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const n = store.importAll(await file.text());
    app.attempts = store.loadAttempts();
    app.settings = store.loadSettings();
    app.state = rebuildState(app.attempts);
    renderGrid(); renderMistakes(); startSession();
    alert(`Imported ${n} attempts.`);
  } catch (err) {
    alert(`Could not read that file: ${err.message}`);
  }
  e.target.value = '';
});

$('reset').addEventListener('click', () => {
  if (!confirm('Erase every attempt and start from no knowledge? This cannot be undone.')) return;
  app.attempts = [];
  store.saveAttempts([]);
  app.state = rebuildState([]);
  renderGrid(); renderMistakes(); startSession();
});

/* Install prompt — Chrome fires this once the PWA criteria are met. */
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  deferredPrompt = e;
  $('install').hidden = false;
});
$('install').addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  $('install').hidden = true;
});
window.addEventListener('appinstalled', () => { $('install').hidden = true; });

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(err =>
      console.warn('service worker not registered:', err.message));
  });
}

/* ───────────────────────────── go ───────────────────────────── */
renderGrid();
renderMistakes();
startSession();
