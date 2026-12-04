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
const APP_VERSION = 'v9';

const app = {
  attempts: store.loadAttempts(),
  settings: store.loadSettings(),
  state: null,
  items: [],
  i: 0,
  answered: false,
  shownAt: 0,
  right: 0,
  mirrors: [],
  meanBefore: new Map(),
};
app.state = rebuildState(app.attempts);

/* The one input element, reused for every sentence: moving it keeps the focus
   and the phone keyboard up, where building a new one each time would not. */
const input = document.createElement('input');
input.id = 'answer';
input.className = 'blank';
input.type = 'text';
input.maxLength = 4;
Object.assign(input, {
  inputMode: 'latin', autocomplete: 'off', autocapitalize: 'off', spellcheck: false,
});
input.setAttribute('autocorrect', 'off');
input.setAttribute('enterkeyhint', 'go');
input.setAttribute('aria-label', 'adjective ending');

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

const POS_LABEL = { noun: 'noun', adj: 'adjective', verb: 'verb', det: 'determiner', word: '' };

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
 * ======================================================================== */
function startSession() {
  app.meanBefore = new Map(CELL_OF.map((c, i) => [i, posteriorMean(app.state.cells[i])]));
  app.items = generateSession(app.state, app.attempts, SESSION_LENGTH, Math.random);
  app.i = 0;
  app.right = 0;
  $('summary').hidden = true;
  $('question').hidden = false;
  showItem();
}

/** Keep a stem and its blank on the same line. */
function appendPart(box, text, blank) {
  const cut = text.lastIndexOf(' ') + 1;
  if (cut > 0) box.appendChild(document.createTextNode(text.slice(0, cut)));
  const nb = document.createElement('span');
  nb.className = 'nobreak';
  nb.appendChild(document.createTextNode(text.slice(cut)));
  nb.appendChild(blank);
  box.appendChild(nb);
}

function showItem() {
  const it = app.items[app.i];
  app.answered = false;

  const hint = app.settings.hints ? it.hint : null;
  it.hint_shown = hint ? 1 : 0;

  input.value = '';
  input.readOnly = false;
  input.className = 'blank';

  const box = $('sentence');
  box.textContent = '';
  app.mirrors = [];
  it.parts.forEach((part, k) => {
    if (k === it.blanks) {               // the tail after the last blank
      // The hint belongs beside the noun whose gender it gives, which is the
      // word straight after the last blank — not parked at the end of the line.
      const m = hint && part.match(/^(\s*\S+?)([.,;:!?]*)(\s[\s\S]*|$)/);
      if (m) {
        box.appendChild(document.createTextNode(m[1] + m[2]));
        const h = document.createElement('span');
        h.className = 'hint';
        h.textContent = `(${hint})`;
        box.appendChild(h);
        box.appendChild(document.createTextNode(m[3]));
      } else {
        box.appendChild(document.createTextNode(part));
      }
      return;
    }
    let blank = input;
    if (k > 0) {
      blank = document.createElement('span');
      blank.className = 'mirror';
      app.mirrors.push(blank);
    }
    appendPart(box, part, blank);
  });

  makeTappable(box);
  hideGloss();

  $('tag').hidden = true;
  $('feedback').hidden = true;
  $('advance').textContent = 'Check';
  $('advance').disabled = false;

  $('counter').textContent = `${app.i + 1} of ${app.items.length}`;
  $('progress-bar').style.width = `${(app.i / app.items.length) * 100}%`;

  input.focus();
  app.shownAt = performance.now();
}

/* Typing in the one input fills every blank of the same phrase, because they
   all take the same ending. */
input.addEventListener('input', () => {
  for (const m of app.mirrors) m.textContent = input.value;
});

function submit() {
  const it = app.items[app.i];
  const given = input.value;
  const res = check(given, it.expected);
  const ms = Math.round(performance.now() - app.shownAt);
  const ts = new Date().toISOString();

  app.attempts.push({
    ts, num: it.num, cell: it.cell_idx, topic: it.topic_idx,
    expected: it.expected, given: String(given), correct: res.correct ? 1 : 0,
    hint_shown: it.hint_shown, ms, error_kind: res.error_kind,
  });
  store.saveAttempts(app.attempts);

  // empty and junk are recorded but never become evidence about a cell.
  if (res.error_kind !== 'empty' && res.error_kind !== 'junk') {
    applyAttempt(app.state, it.cell_idx, it.topic_idx, res.correct, ts);
  }
  if (res.correct) app.right++;

  app.answered = true;
  input.readOnly = true;
  const mark = res.correct ? 'right' : 'wrong';
  input.className = 'blank ' + mark;
  for (const m of app.mirrors) {
    m.textContent = it.expected;
    m.className = 'mirror ' + mark;
  }

  $('verdict').textContent = res.correct ? 'Right'
    : res.error_kind === 'empty' ? 'Nothing typed — not counted'
    : res.error_kind === 'junk' ? 'Not one of the five endings — not counted'
    : 'Not this one';
  $('solution').innerHTML = res.correct ? '' : solutionHtml(it);
  $('explanation').textContent = res.correct ? '' : it.explanation;
  if (!res.correct) makeTappable($('solution'));

  $('tag').textContent = `${it.cell.name} · ${it.topic.name}`;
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

const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

/** The sentence with every removed ending put back and marked. */
function solutionHtml(it) {
  return it.parts.map(esc).join(`<b>${esc(it.expected)}</b>`);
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
  $('score').textContent = `${app.right} of ${app.items.length} right`;

  const moved = CELL_OF
    .map((c, i) => ({ c, d: posteriorMean(app.state.cells[i]) - (app.meanBefore.get(i) ?? 0) }))
    .filter(x => Math.abs(x.d) > 0.004)
    .sort((a, b) => Math.abs(b.d) - Math.abs(a.d))
    .slice(0, 2);

  $('moved').textContent = moved.length
    ? 'Moved most: ' + moved.map(x =>
        `${x.c.name} ${x.d > 0 ? '↑' : '↓'}${Math.abs(Math.round(x.d * 100))}`).join(', ')
    : 'No cell moved much.';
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
            title="${esc(d.cell.name)} · ${pct} · ${d.n} scored · ${d.available} sentences">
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
        <td class="bar" title="${d.available} sentences"><span class="track"><span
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
      <td class="sent">${r.item ? solutionHtml(r.item) : '—'}</td>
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
  if (screen === 'practice' && !app.answered && $('summary').hidden) input.focus();
}

for (const t of document.querySelectorAll('.tab')) {
  t.addEventListener('click', () => show(t.dataset.screen));
}

input.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  e.stopPropagation();   // the last Enter must not also reach the restart handler
  if (app.answered) advance(); else submit();
});
// Keep Enter working after a tap elsewhere on the page.
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  if (!$('screen-practice').classList.contains('active')) return;
  if (document.activeElement === input || $('settings').open) return;
  if (!$('summary').hidden) { e.preventDefault(); startSession(); return; }
  e.preventDefault();
  if (app.answered) advance(); else submit();
});
$('advance').addEventListener('click', () => {
  if (app.answered) advance(); else submit();
  // Re-focusing inside the click gesture reopens the phone keyboard.
  if (!app.answered) input.focus();
});

$('again').addEventListener('click', startSession);

$('settings-open').addEventListener('click', () => {
  $('hints-toggle').checked = !!app.settings.hints;
  const scored = app.attempts.filter(a => a.error_kind !== 'empty' && a.error_kind !== 'junk');
  const days = new Set(app.attempts.map(a => a.ts.slice(0, 10))).size;
  const acc = scored.length
    ? Math.round(100 * scored.filter(a => a.correct).length / scored.length) : 0;
  $('stats').textContent =
    `${scored.length} scored attempts over ${days} day${days === 1 ? '' : 's'}, ${acc}% right.`;
  const seen = new Set(app.attempts.map(a => a.num)).size;
  $('bank').textContent =
    `${ITEMS.length.toLocaleString('en')} sentences in the bank, ${seen.toLocaleString('en')} seen at least once.`;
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
