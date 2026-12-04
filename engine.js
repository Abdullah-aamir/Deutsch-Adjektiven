/* engine.js — selection, scoring, storage, reporting.
 *
 * No part of this file decides what a correct ending is. It decides which
 * sentence to put in front of you; every answer travels with the sentence and
 * was looked up in the tables in data.js when the bank was built.
 *
 * A sentence holds one blank for every adjective whose ending depends on the
 * case, the gender or the word in front of it — 2.6 of them on average. Each
 * blank is its own exercise, with its own cell, its own category and its own
 * line in the log, so one sentence can train four cells at once.
 */

import {
  CELL_LIST, CELL_BY_KEY, TOPIC_LIST, TOPIC_BY_KEY, HINT_ARTICLE, PATTERNS,
} from './data.js';
import { ITEMS, CELLS, TOPICS, SECTIONS } from './sentences.js';

export const LAMBDA = 0.98;            // forgetting factor, ~50 attempts of memory
export const SESSION_LENGTH = 20;      // sentences, not blanks
export const ITEM_REPEAT_WINDOW = 400; // sentences not to show again yet
export const CELL_SPACING = 4;         // don't aim at the same cell twice inside this

/* ===========================================================================
 * Random numbers. Seedable, so the tests are deterministic.
 * ======================================================================== */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const defaultRng = () => Math.random();
const pick = (arr, rng) => arr[Math.floor(rng() * arr.length)];

/* Marsaglia-Tsang gamma, then beta = g1 / (g1 + g2). */
function gammaVariate(k, rng) {
  if (k < 1) {
    const u = rng() || 1e-12;
    return gammaVariate(1 + k, rng) * Math.pow(u, 1 / k);
  }
  const d = k - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x, v;
    do {
      const u1 = rng() || 1e-12, u2 = rng();
      x = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = rng() || 1e-12;
    if (u < 1 - 0.0331 * x * x * x * x) return d * v;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}
export function betaVariate(alpha, beta, rng) {
  const g1 = gammaVariate(alpha, rng);
  const g2 = gammaVariate(beta, rng);
  return g1 / (g1 + g2) || 0;
}

/* ===========================================================================
 * The bank, indexed once at load.
 * ======================================================================== */
const I_NUM = 0, I_TEXT = 1, I_BLANKS = 2, I_SEC = 3;
const B_END = 0, B_CELL = 1, B_TOPIC = 2, B_HINT = 3;

export const CELL_OF = CELLS.map(k => CELL_BY_KEY.get(k));
export const TOPIC_OF = TOPICS.map(k => TOPIC_BY_KEY.get(k));

export const byCell = CELLS.map(() => []);                 // items holding that cell
export const byCellTopic = CELLS.map(() => TOPICS.map(() => []));
export const topicsOfCell = CELLS.map(() => []);
export const itemByNum = new Map();
export const cellCounts = CELLS.map(() => 0);              // blanks, not items
export const topicCounts = TOPICS.map(() => 0);

ITEMS.forEach((row, i) => {
  itemByNum.set(row[I_NUM], i);
  const cells = new Set(), pairs = new Set();
  for (const b of row[I_BLANKS]) {
    cellCounts[b[B_CELL]]++;
    topicCounts[b[B_TOPIC]]++;
    cells.add(b[B_CELL]);
    pairs.add(b[B_CELL] + ':' + b[B_TOPIC]);
  }
  for (const c of cells) byCell[c].push(i);
  for (const p of pairs) {
    const [c, t] = p.split(':').map(Number);
    byCellTopic[c][t].push(i);
  }
});
byCellTopic.forEach((topics, c) => {
  topics.forEach((list, t) => { if (list.length) topicsOfCell[c].push(t); });
});
export const itemCounts = byCell.map(l => l.length);

/** Turn a bank row into the object the screen needs. */
export function buildItem(index, targetCell = null) {
  const row = ITEMS[index];
  const parts = row[I_TEXT].split('~');
  const blanks = row[I_BLANKS].map((b, i) => ({
    i,
    expected: b[B_END],
    cell_idx: b[B_CELL],
    topic_idx: b[B_TOPIC],
    cell: CELL_OF[b[B_CELL]],
    topic: TOPIC_OF[b[B_TOPIC]],
    hint: b[B_HINT] ? HINT_ARTICLE[CELL_OF[b[B_CELL]].gn] : null,
    hint_shown: 0,
  }));
  return {
    index,
    num: row[I_NUM],
    parts,                                   // n+1 text pieces around n blanks
    blanks,
    target: targetCell,                      // the cell this sentence was drawn for
    section: SECTIONS[row[I_SEC]],
    full_sentence: parts.map((p, i) => p + (blanks[i] ? blanks[i].expected : '')).join(''),
  };
}

/* ===========================================================================
 * Mastery — one Beta posterior per cell and one per topic.
 * ======================================================================== */
export const posteriorMean = s => s.alpha / (s.alpha + s.beta);
export function posteriorSd(s) {
  const a = s.alpha, b = s.beta, n = a + b;
  return Math.sqrt((a * b) / (n * n * (n + 1)));
}

export function freshState() {
  return {
    cells: CELLS.map(() => ({ alpha: 1, beta: 1, n: 0, last_seen: null })),
    topics: TOPICS.map(() => ({ alpha: 1, beta: 1, n: 0, last_seen: null })),
  };
}

function bump(s, correct, ts) {
  const c = correct ? 1 : 0;
  s.alpha = LAMBDA * s.alpha + c;
  s.beta = LAMBDA * s.beta + (1 - c);
  s.n = (s.n || 0) + 1;
  s.last_seen = ts;
}

/** Apply one scored blank to both axes. empty and junk never reach here. */
export function applyAttempt(state, cellIdx, topicIdx, correct, ts) {
  bump(state.cells[cellIdx], correct, ts);
  if (topicIdx != null && state.topics[topicIdx]) bump(state.topics[topicIdx], correct, ts);
  return state;
}

/** Rebuild the whole state from the log. Derived data, always replayable. */
export function rebuildState(attempts) {
  const state = freshState();
  const ordered = [...attempts].sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
  for (const a of ordered) {
    if (a.error_kind === 'empty' || a.error_kind === 'junk') continue;
    if (a.cell == null || !state.cells[a.cell]) continue;
    applyAttempt(state, a.cell, a.topic, !!a.correct, a.ts);
  }
  return state;
}

/* ===========================================================================
 * Selection — Thompson sampling, inverted for weakness-seeking.
 *
 * One draw from each posterior, take the lowest. It favours what you are bad
 * at, still revisits strong cells through the tails, and explores thin
 * evidence because those posteriors are wide. No thresholds to tune.
 *
 * Two axes, in order: first which grammatical cell, then which kind of word
 * in front of the adjective. A learner can be solid on the dative and still
 * lose every sentence that starts with "sämtliche".
 * ======================================================================== */
function lowestDraw(states, idxs, rng, avoid) {
  let best = null, bestDraw = Infinity, bestAny = null, bestAnyDraw = Infinity;
  for (const i of idxs) {
    const s = states[i];
    const draw = betaVariate(s.alpha, s.beta, rng);
    if (draw < bestAnyDraw) { bestAnyDraw = draw; bestAny = i; }
    if (avoid && avoid.has(i)) continue;
    if (draw < bestDraw) { bestDraw = draw; best = i; }
  }
  return best == null ? bestAny : best;
}

const ALL_CELLS = CELLS.map((_, i) => i);

export function nextCell(state, rng = defaultRng, avoid = null) {
  return lowestDraw(state.cells, ALL_CELLS, rng, avoid);
}
export function nextTopic(state, cellIdx, rng = defaultRng) {
  return lowestDraw(state.topics, topicsOfCell[cellIdx], rng, null);
}

/**
 * One sentence. The weakest cell decides the grammar, the weakest category
 * within that cell decides the construction, and the sentence is drawn at
 * random from everything the bank holds for that pair. Whatever else the
 * sentence happens to contain gets practised too.
 */
export function nextIndex(state, seen, recentCells, rng = defaultRng) {
  const avoid = new Set(recentCells.slice(-CELL_SPACING));
  for (let tries = 0; tries < 60; tries++) {
    const cellIdx = nextCell(state, rng, avoid);
    const topicIdx = nextTopic(state, cellIdx, rng);
    for (const pool of [byCellTopic[cellIdx][topicIdx], byCell[cellIdx]]) {
      const fresh = pool.filter(i => !seen.has(i));
      if (fresh.length) return { index: pick(fresh, rng), cell: cellIdx };
    }
  }
  // Every sentence for every weak cell has been seen recently: take the
  // weakest cell and allow a repeat rather than fail.
  const cellIdx = nextCell(state, rng, null);
  return { index: pick(byCell[cellIdx], rng), cell: cellIdx };
}

/** A whole session, drawn up front so nothing is computed while you wait. */
export function generateSession(state, attempts, n = SESSION_LENGTH, rng = defaultRng) {
  const seen = new Set();
  for (const a of attempts.slice(-ITEM_REPEAT_WINDOW)) {
    const i = itemByNum.get(a.num);
    if (i !== undefined) seen.add(i);
  }
  const cells = [];
  const items = [];
  for (let k = 0; k < n; k++) {
    const { index, cell } = nextIndex(state, seen, cells, rng);
    seen.add(index);
    cells.push(cell);
    items.push(buildItem(index, cell));
  }
  return items;
}

/* ===========================================================================
 * Answer checking. A blank holds an ending, so the answer space is five
 * strings and none of them needs a key the learner does not have.
 * ======================================================================== */
export const VALID_ENDINGS = new Set(['e', 'en', 'er', 'es', 'em']);

export function check(given, expected) {
  const g = String(given ?? '').trim().toLowerCase().replace(/^-+/, '');
  if (!g) return { correct: false, error_kind: 'empty' };
  if (!VALID_ENDINGS.has(g)) return { correct: false, error_kind: 'junk' };
  return g === expected
    ? { correct: true, error_kind: null }
    : { correct: false, error_kind: 'ending' };
}

/* ===========================================================================
 * Storage. localStorage, compact rows, one row per blank.
 * ======================================================================== */
const KEY_ATTEMPTS = 'aet.attempts.v3';
const KEY_SETTINGS = 'aet.settings.v3';
const MAX_ATTEMPTS = 40000;

const FIELDS = ['ts', 'num', 'bi', 'cell', 'topic', 'expected', 'given', 'correct',
  'hint_shown', 'ms', 'error_kind'];

const toRow = a => FIELDS.map(f => a[f]);
const fromRow = r => Object.fromEntries(FIELDS.map((f, i) => [f, r[i]]));

function safeParse(raw, fallback) {
  try { return raw ? JSON.parse(raw) : fallback; } catch { return fallback; }
}

export const store = {
  loadAttempts() {
    return safeParse(localStorage.getItem(KEY_ATTEMPTS), []).map(fromRow);
  },
  saveAttempts(attempts) {
    const trimmed = attempts.slice(-MAX_ATTEMPTS);
    try {
      localStorage.setItem(KEY_ATTEMPTS, JSON.stringify(trimmed.map(toRow)));
    } catch (e) {
      console.warn('storage full, keeping the last 10000 attempts', e);
      localStorage.setItem(KEY_ATTEMPTS, JSON.stringify(trimmed.slice(-10000).map(toRow)));
    }
  },
  loadSettings() {
    return Object.assign({ hints: true }, safeParse(localStorage.getItem(KEY_SETTINGS), {}));
  },
  saveSettings(s) { localStorage.setItem(KEY_SETTINGS, JSON.stringify(s)); },
  exportAll() {
    return JSON.stringify({
      version: 3,
      exported: new Date().toISOString(),
      attempts: this.loadAttempts(),
      settings: this.loadSettings(),
    }, null, 2);
  },
  importAll(json) {
    const data = JSON.parse(json);
    if (!Array.isArray(data.attempts)) throw new Error('no attempts in that file');
    this.saveAttempts(data.attempts);
    if (data.settings) this.saveSettings(data.settings);
    return data.attempts.length;
  },
};

/* ===========================================================================
 * Reporting
 * ======================================================================== */
function countBy(attempts, field, size) {
  const out = new Array(size).fill(0);
  for (const a of attempts) {
    if (a.error_kind === 'empty' || a.error_kind === 'junk') continue;
    if (a[field] != null && out[a[field]] !== undefined) out[a[field]]++;
  }
  return out;
}

export function gridData(state, attempts) {
  const counts = countBy(attempts, 'cell', CELLS.length);
  return CELL_OF.map((cell, i) => ({
    cell, index: i, n: counts[i], available: cellCounts[i],
    mean: posteriorMean(state.cells[i]),
    sd: posteriorSd(state.cells[i]),
  }));
}

export function topicData(state, attempts) {
  const counts = countBy(attempts, 'topic', TOPICS.length);
  return TOPIC_OF.map((topic, i) => ({
    topic, index: i, n: counts[i], available: topicCounts[i],
    mean: posteriorMean(state.topics[i]),
    sd: posteriorSd(state.topics[i]),
  }));
}

export function mistakes(attempts, limit = 50) {
  return attempts
    .filter(a => !a.correct && a.error_kind === 'ending')
    .slice(-limit).reverse()
    .map(a => {
      const i = itemByNum.get(a.num);
      return {
        ...a,
        item: i === undefined ? null : buildItem(i),
        cell: CELL_OF[a.cell] || null,
        topic: TOPIC_OF[a.topic] || null,
      };
    });
}

export function historyByDay(attempts, days = 30) {
  const cutoff = Date.now() - days * 864e5;
  const byDay = new Map();
  for (const a of attempts) {
    if (!(Date.parse(a.ts) >= cutoff)) continue;
    if (a.error_kind === 'empty' || a.error_kind === 'junk') continue;
    const d = a.ts.slice(0, 10);
    const e = byDay.get(d) || { date: d, n: 0, right: 0 };
    e.n++; if (a.correct) e.right++;
    byDay.set(d, e);
  }
  return [...byDay.values()]
    .map(e => ({ ...e, accuracy: e.n ? e.right / e.n : 0 }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}

export { CELL_LIST, TOPIC_LIST, PATTERNS, ITEMS, SECTIONS };
