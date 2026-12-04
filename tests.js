/* tests.js — what lets you trust the app enough to study from it.
 *
 * The ones that carry the weight are 3, 4, 14, 17 and 19: every answer key is
 * recomputed from the declension tables, every sentence is reassembled from
 * its blanks, the selector is shown actually chasing a weakness, no word you
 * can tap comes up blank, and no adjective is left with its ending on display.
 *
 * Run: node tests.js
 */

import {
  PATTERNS, WEAK, MIXED, STRONG, CELL_LIST, CELL_BY_KEY, TOPIC_LIST,
  CASES, GENDERS, PATTERN_KEYS, HINT_ARTICLE,
} from './data.js';
import { ITEMS, CELLS, TOPICS, SECTIONS } from './sentences.js';
import { ENTRIES, LOOKUP, POS } from './glossary.js';
import {
  mulberry32, buildItem, generateSession, nextCell, nextTopic,
  check, freshState, applyAttempt, rebuildState, posteriorMean,
  byCell, byCellTopic, topicsOfCell, cellCounts, topicCounts, itemCounts, itemByNum,
  CELL_OF, TOPIC_OF, VALID_ENDINGS, CELL_SPACING, SESSION_LENGTH,
} from './engine.js';

let passed = 0, failed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; console.log(`  pass  ${name}`); }
  catch (e) { failed++; failures.push([name, e.message]); console.log(`  FAIL  ${name}\n        ${e.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function eq(a, b, msg) { if (a !== b) throw new Error(`${msg || ''} expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); }

const I_NUM = 0, I_TEXT = 1, I_BLANKS = 2, I_SEC = 3;
const B_END = 0, B_CELL = 1, B_TOPIC = 2, B_HINT = 3;
const BLANKS = ITEMS.reduce((n, r) => n + r[I_BLANKS].length, 0);
const fill = row => row[I_TEXT].split('~')
  .map((p, i) => p + (row[I_BLANKS][i] ? row[I_BLANKS][i][B_END] : '')).join('');

console.log('\nAdjective Endings Trainer — test suite\n');

/* ===========================================================================
 * 1-2. The tables. This is the one place a human checks the grammar;
 *      everything downstream inherits this verification.
 * ======================================================================== */
test('1. The three declension tables match a grammar reference', () => {
  const golden = {
    weak:   'e  e  e  en | en e  e  en | en en en en | en en en en',
    mixed:  'er e  es en | en e  es en | en en en en | en en en en',
    strong: 'er e  es e  | en e  es e  | em er em en | en er en er',
  };
  for (const p of PATTERN_KEYS) {
    const rows = golden[p].split('|').map(r => r.trim().split(/\s+/));
    CASES.forEach((k, ri) => {
      GENDERS.forEach((g, gi) => eq(PATTERNS[p][k][g], rows[ri][gi], `${p} ${k} ${g}:`));
    });
  }
  eq(STRONG.nom.pl, 'e', 'bare plural nominative is -e, not -en:');
  eq(STRONG.gen.m, 'en', 'strong genitive masculine is -en, not -es:');
  eq(STRONG.gen.n, 'en', 'strong genitive neuter is -en, not -es:');
  eq(STRONG.dat.f, 'er', 'strong dative feminine is -er:');
  eq(MIXED.nom.m, 'er', 'ein has no ending, so the adjective takes -er:');
  eq(WEAK.nom.m, 'e', 'der shows it all, so the adjective is -e:');
});

test('2. All 48 cells exist, each with an ending from its table and an explanation', () => {
  eq(CELL_LIST.length, 48, 'cell count');
  eq(new Set(CELL_LIST.map(c => c.key)).size, 48, 'unique keys');
  for (const c of CELL_LIST) {
    eq(c.ending, PATTERNS[c.pattern][c.kasus][c.gn], `${c.key}:`);
    assert(VALID_ENDINGS.has(c.ending), `${c.key}: ${c.ending} is not one of the five endings`);
    assert(c.explanation && c.explanation.length > 30, `${c.key}: no real explanation`);
    assert(/[.!][)]?$/.test(c.explanation), `${c.key}: explanation is not a sentence`);
  }
  eq(CELLS.length, 48, 'bank cell list');
  for (const k of CELLS) assert(CELL_BY_KEY.has(k), `bank names an unknown cell ${k}`);
});

/* ===========================================================================
 * 3-8. The bank.
 * ======================================================================== */
test('3. Every answer key in the bank equals the table, recomputed here', () => {
  let n = 0;
  for (const row of ITEMS) {
    for (const b of row[I_BLANKS]) {
      const cell = CELL_OF[b[B_CELL]];
      const want = PATTERNS[cell.pattern][cell.kasus][cell.gn];
      if (b[B_END] !== want) {
        throw new Error(`sentence ${row[I_NUM]} (${cell.key}) says -${b[B_END]}, table says -${want}`);
      }
      n++;
    }
  }
  assert(n > 12000, `only ${n} blanks in the bank`);
  console.log(`        ${n} keys checked against the tables`);
});

test('4. Every sentence reassembles from its blanks and is well formed', () => {
  for (const row of ITEMS) {
    const num = row[I_NUM], text = row[I_TEXT];
    const marks = (text.match(/~/g) || []).length;
    eq(marks, row[I_BLANKS].length, `${num}: blanks and markers disagree:`);
    assert(marks >= 1, `${num}: no blank`);
    const whole = fill(row);
    assert(!whole.includes('~'), `${num}: blank left over`);
    assert(/^[A-ZÄÖÜ]/.test(whole), `${num}: must start with a capital: ${whole}`);
    assert(/[.!?]$/.test(whole), `${num}: must end with punctuation: ${whole}`);
    assert(!/\s{2,}/.test(whole), `${num}: double space: ${whole}`);
    assert(!/\s[.!?,]/.test(whole), `${num}: space before punctuation: ${whole}`);
    assert(!/[*_\[\]{}<>#|]/.test(whole), `${num}: markup left in: ${whole}`);
    for (const part of text.split('~').slice(0, -1)) {
      assert(/[a-zäöüß]$/.test(part), `${num}: blank does not follow an adjective stem: ${text}`);
    }
    for (const b of row[I_BLANKS]) {
      assert(VALID_ENDINGS.has(b[B_END]), `${num}: odd ending ${b[B_END]}`);
      assert(CELL_OF[b[B_CELL]] && TOPIC_OF[b[B_TOPIC]], `${num}: bad cell or topic index`);
    }
  }
  console.log(`        ${ITEMS.length} sentences, ${BLANKS} blanks (${(BLANKS / ITEMS.length).toFixed(2)} each)`);
});

test('5. Item numbers are unique and inside the document range', () => {
  const nums = ITEMS.map(r => r[I_NUM]);
  eq(new Set(nums).size, nums.length, 'unique numbers');
  for (const n of nums) assert(n >= 1 && n <= 5000, `number out of range: ${n}`);
  eq(itemByNum.size, ITEMS.length, 'number index');
  for (let i = 1; i < nums.length; i++) assert(nums[i] > nums[i - 1], 'bank is not in document order');
});

test('6. Coverage: every cell and every category has enough blanks', () => {
  const thinCells = CELLS.map((k, i) => [k, cellCounts[i]]).filter(([, n]) => n < 25);
  assert(!thinCells.length, `thin cells: ${thinCells.map(x => x.join('=')).join(', ')}`);
  const thinTopics = TOPICS.map((k, i) => [k, topicCounts[i]]).filter(([, n]) => n < 50);
  assert(!thinTopics.length, `thin categories: ${thinTopics.map(x => x.join('=')).join(', ')}`);
  for (let c = 0; c < CELLS.length; c++) {
    assert(topicsOfCell[c].length >= 1, `${CELLS[c]} has no category`);
    assert(byCell[c].length >= 20, `${CELLS[c]} appears in only ${byCell[c].length} sentences`);
    for (const t of topicsOfCell[c]) {
      for (const i of byCellTopic[c][t]) {
        assert(ITEMS[i][I_BLANKS].some(b => b[B_CELL] === c && b[B_TOPIC] === t),
          `${CELLS[c]}/${TOPICS[t]} indexes a sentence that has no such blank`);
      }
    }
  }
  eq(TOPIC_LIST.length, TOPICS.length, 'topic list');
  console.log(`        thinnest cell ${Math.min(...cellCounts)} blanks in ${Math.min(...itemCounts)} sentences`);
});

test('7. The gender hint appears only where nothing reveals the gender', () => {
  let hinted = 0;
  ITEMS.forEach((row, i) => {
    const item = buildItem(i);
    row[I_BLANKS].forEach((b, k) => {
      if (!b[B_HINT]) { eq(item.blanks[k].hint, null, `${row[I_NUM]}: unflagged blank has a hint:`); return; }
      hinted++;
      const cell = CELL_OF[b[B_CELL]];
      assert(cell.gn !== 'pl', `${row[I_NUM]}: a plural hint says nothing`);
      eq(item.blanks[k].hint, HINT_ARTICLE[cell.gn], `${row[I_NUM]}: hint:`);
    });
  });
  assert(hinted > 100, `only ${hinted} hinted blanks`);
  console.log(`        ${hinted} blanks carry a gender hint`);
});

test('8. Sections line up with the bank', () => {
  for (const row of ITEMS) {
    const s = SECTIONS[row[I_SEC]];
    assert(s && s.length >= 2 && s[0] && s[1], `sentence ${row[I_NUM]}: bad section`);
    assert(/^Teil \d+:/.test(s[0]), `odd part title: ${s[0]}`);
  }
});

/* ===========================================================================
 * 9-16. Scoring and selection.
 * ======================================================================== */
test('9. Round trip: correct raises alpha, wrong raises beta, junk moves neither', () => {
  eq(check('en', 'en').correct, true);
  eq(check('EN ', 'en').correct, true, 'case and space tolerated');
  eq(check('-em', 'em').correct, true, 'leading dash tolerated');
  eq(check('', 'en').error_kind, 'empty');
  eq(check('xyz', 'en').error_kind, 'junk');
  eq(check('schön', 'en').error_kind, 'junk');
  eq(check('er', 'en').error_kind, 'ending');

  const s = freshState();
  applyAttempt(s, 3, 1, true, '2026-01-01T00:00:00Z');
  assert(s.cells[3].alpha > 1 && s.cells[3].beta < 1, 'correct must raise the cell alpha');
  assert(s.topics[1].alpha > 1, 'correct must raise the topic alpha');
  const s2 = freshState();
  applyAttempt(s2, 3, 1, false, '2026-01-01T00:00:00Z');
  assert(s2.cells[3].beta > 1 && s2.cells[3].alpha < 1, 'wrong must raise the cell beta');

  const rebuilt = rebuildState([
    { ts: '2026-01-01T00:00:00Z', num: 1, bi: 0, cell: 3, topic: 1, correct: 0, error_kind: 'junk' },
    { ts: '2026-01-01T00:00:01Z', num: 2, bi: 0, cell: 3, topic: 1, correct: 0, error_kind: 'empty' },
  ]);
  eq(rebuilt.cells[3].alpha, 1, 'junk must not move alpha');
  eq(rebuilt.cells[3].beta, 1, 'junk must not move beta');
  eq(rebuilt.topics[1].beta, 1, 'junk must not move the topic either');
});

test('10. Selection: a weak cell is chosen more than 60% of the time', () => {
  const state = freshState();
  for (const s of state.cells) { s.alpha = 10; s.beta = 10; }
  const weak = 37;
  state.cells[weak].alpha = 1; state.cells[weak].beta = 20;
  const rng = mulberry32(2026);
  let hits = 0;
  for (let i = 0; i < 1000; i++) if (nextCell(state, rng) === weak) hits++;
  assert(hits > 600, `weak cell selected only ${hits}/1000 times`);
});

test('11. Selection: inside a cell, a weak category is preferred', () => {
  const state = freshState();
  const cellIdx = CELLS.findIndex((_, i) => topicsOfCell[i].length >= 3);
  assert(cellIdx >= 0, 'no multi-category cell to test');
  for (const t of topicsOfCell[cellIdx]) { state.topics[t].alpha = 10; state.topics[t].beta = 10; }
  const weak = topicsOfCell[cellIdx][1];
  state.topics[weak].alpha = 1; state.topics[weak].beta = 20;
  const rng = mulberry32(7);
  let hits = 0;
  for (let i = 0; i < 1000; i++) if (nextTopic(state, cellIdx, rng) === weak) hits++;
  assert(hits > 600, `weak category selected only ${hits}/1000 times`);
});

test('12. A session is 20 fresh sentences, each aimed at a cell it contains', () => {
  const rng = mulberry32(5);
  const items = generateSession(freshState(), [], SESSION_LENGTH, rng);
  eq(items.length, SESSION_LENGTH);
  eq(new Set(items.map(i => i.num)).size, SESSION_LENGTH, 'no sentence may repeat in a session');
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    assert(it.blanks.length >= 1, 'every sentence needs a blank');
    eq(it.parts.length, it.blanks.length + 1, 'parts and blanks must line up');
    assert(it.blanks.some(b => b.cell_idx === it.target),
      `sentence ${it.num} was drawn for ${CELLS[it.target]} but has no such blank`);
    for (let j = Math.max(0, i - CELL_SPACING); j < i; j++) {
      assert(it.target !== items[j].target,
        `the same cell was aimed at twice inside ${CELL_SPACING} sentences`);
    }
  }
});

test('13. Sentences already answered are not shown again while others remain', () => {
  const rng = mulberry32(11);
  const state = freshState();
  const attempts = [];
  const seen = new Set();
  for (let s = 0; s < 8; s++) {
    for (const it of generateSession(state, attempts, SESSION_LENGTH, rng)) {
      assert(!seen.has(it.num), `sentence ${it.num} came back inside the no-repeat window`);
      seen.add(it.num);
      it.blanks.forEach((b, k) => {
        const ts = new Date(Date.UTC(2026, 0, 1) + attempts.length * 1000).toISOString();
        attempts.push({ ts, num: it.num, bi: k, cell: b.cell_idx, topic: b.topic_idx,
          expected: b.expected, given: b.expected, correct: 1, hint_shown: 0, ms: 900, error_kind: null });
        applyAttempt(state, b.cell_idx, b.topic_idx, true, ts);
      });
    }
  }
  eq(seen.size, 8 * SESSION_LENGTH, 'every sentence in eight sessions distinct');
});

test('14. The app really chases a weakness: one bad cell takes over the queue', () => {
  const rng = mulberry32(99);
  const state = freshState();
  const attempts = [];
  const WEAK_CELL = 44;                       // strong | gen | m, the -en trap
  let served = 0, weakServed = 0;

  for (let s = 0; s < 25; s++) {
    for (const it of generateSession(state, attempts, SESSION_LENGTH, rng)) {
      served++;
      if (it.target === WEAK_CELL) weakServed++;
      it.blanks.forEach((b, k) => {
        const correct = b.cell_idx !== WEAK_CELL;   // a learner who fails only that cell
        const ts = new Date(Date.UTC(2026, 0, 1) + attempts.length * 1000).toISOString();
        attempts.push({ ts, num: it.num, bi: k, cell: b.cell_idx, topic: b.topic_idx,
          expected: b.expected, given: correct ? b.expected : 'es', correct: correct ? 1 : 0,
          hint_shown: 0, ms: 900, error_kind: correct ? null : 'ending' });
        applyAttempt(state, b.cell_idx, b.topic_idx, correct, ts);
      });
    }
  }
  const share = weakServed / served;
  assert(share > 0.08, `the weak cell was aimed at in only ${(share * 100).toFixed(1)}% of sentences`);
  assert(posteriorMean(state.cells[WEAK_CELL]) < 0.25, 'the weak cell should read as weak');
  const others = state.cells.filter((_, i) => i !== WEAK_CELL).map(posteriorMean);
  assert(Math.min(...others) > 0.5, 'cells answered correctly should not read as weak');
  console.log(`        weak cell aimed at in ${(share * 100).toFixed(1)}% of ${served} sentences (even split: 2.1%)`);
});

test('15. State rebuild reproduces the whole state exactly', () => {
  const rng = mulberry32(31);
  const state = freshState();
  const attempts = [];
  for (let s = 0; s < 15; s++) {
    for (const it of generateSession(state, attempts, SESSION_LENGTH, rng)) {
      it.blanks.forEach((b, k) => {
        const roll = rng();
        const given = roll < 0.6 ? b.expected : (roll < 0.9 ? 'en' : 'zzz');
        const res = check(given, b.expected);
        const ts = new Date(Date.UTC(2026, 0, 1) + attempts.length * 1000).toISOString();
        attempts.push({ ts, num: it.num, bi: k, cell: b.cell_idx, topic: b.topic_idx,
          expected: b.expected, given, correct: res.correct ? 1 : 0, hint_shown: 0,
          ms: 1200, error_kind: res.error_kind });
        if (res.error_kind !== 'empty' && res.error_kind !== 'junk') {
          applyAttempt(state, b.cell_idx, b.topic_idx, res.correct, ts);
        }
      });
    }
  }
  const rebuilt = rebuildState(attempts);
  for (let i = 0; i < CELLS.length; i++) {
    assert(Math.abs(rebuilt.cells[i].alpha - state.cells[i].alpha) < 1e-9, `${CELLS[i]} alpha drift`);
    assert(Math.abs(rebuilt.cells[i].beta - state.cells[i].beta) < 1e-9, `${CELLS[i]} beta drift`);
  }
  for (let i = 0; i < TOPICS.length; i++) {
    assert(Math.abs(rebuilt.topics[i].alpha - state.topics[i].alpha) < 1e-9, `${TOPICS[i]} alpha drift`);
  }
  console.log(`        ${attempts.length} answers replayed, no drift`);
});

test('16. Nothing starves: every cell can still serve when its sentences are used up', () => {
  const state = freshState();
  const thin = itemCounts.indexOf(Math.min(...itemCounts));
  const attempts = byCell[thin].map((i, k) => ({
    ts: new Date(Date.UTC(2026, 0, 1) + k * 1000).toISOString(),
    num: ITEMS[i][I_NUM], bi: 0, cell: thin, topic: ITEMS[i][I_BLANKS][0][B_TOPIC],
    expected: 'x', given: 'xx', correct: 0, hint_shown: 0, ms: 900, error_kind: 'ending',
  }));
  for (const a of attempts) applyAttempt(state, a.cell, a.topic, false, a.ts);
  const items = generateSession(state, attempts, SESSION_LENGTH, mulberry32(3));
  eq(items.length, SESSION_LENGTH, 'a session must still be produced');
  for (const it of items) assert(it.blanks.every(b => b.expected), 'every blank needs an answer');
});

/* ===========================================================================
 * 17-19. The glossary, and the promise that nothing is given away.
 * ======================================================================== */
const WORD = /\p{L}+(?:[-'’]\p{L}+)*/gu;
const look = w => {
  const i = LOOKUP[w] !== undefined ? LOOKUP[w] : LOOKUP[w.toLowerCase()];
  return i === undefined ? null : ENTRIES[i];
};

test('17. Every word of every sentence, as shown, has an English gloss', () => {
  const missing = new Map();
  let words = 0;
  for (const row of ITEMS) {
    for (const w of row[I_TEXT].match(WORD) || []) {
      words++;
      if (!look(w)) missing.set(w, (missing.get(w) || 0) + 1);
    }
    for (const w of fill(row).match(WORD) || []) {
      if (!look(w)) missing.set(w, (missing.get(w) || 0) + 1);
    }
  }
  assert(!missing.size,
    `${missing.size} word(s) with no gloss: ${[...missing.keys()].slice(0, 20).join(', ')}`);
  console.log(`        ${words} word tokens, all glossed`);
});

test('18. The glossary itself is well formed', () => {
  assert(ENTRIES.length > 1000, `only ${ENTRIES.length} entries`);
  for (const [form, en, pos] of ENTRIES) {
    assert(form && form.trim(), 'entry with no dictionary form');
    assert(en && en.trim().length >= 1, `entry ${form} has no gloss`);
    assert(POS[pos], `entry ${form} has an unknown part of speech`);
  }
  for (const [surface, i] of Object.entries(LOOKUP)) {
    assert(ENTRIES[i], `${surface} points at a missing entry`);
    assert(!/\s/.test(surface), `lookup key is not one word: ${surface}`);
  }
  eq(ENTRIES[LOOKUP['Kranken']][0], 'der/die Kranke', 'capitalised lookup wins:');
  console.log(`        ${ENTRIES.length} entries, ${Object.keys(LOOKUP).length} surface forms`);
});

test('19. No adjective is left with its ending on display', () => {
  // An ending anywhere in the sentence is a free answer for the blank beside
  // it, so every adjective the grammar inflects has to be blanked. What may
  // still show an ending: a predicative adjective ("sind müde"), and the
  // adverbs built from one ("am besten", "lange nicht"), because those take
  // no ending from case or gender at all.
  const ADVERBIAL = /\bam (besten|billigsten|liebsten|schönsten|meisten)\b/g;
  const bad = new Map();
  for (const row of ITEMS) {
    const text = row[I_TEXT].replace(ADVERBIAL, '');
    for (const m of text.matchAll(/(\p{L}+)(~?)/gu)) {
      const [, word, isBlank] = m;
      if (isBlank) continue;                       // already a blank
      const e = look(word);
      if (!e || POS[e[2]] !== 'adj') continue;
      // inflected if the surface differs from the dictionary form it maps to
      if (word.toLowerCase() === e[0].toLowerCase()) continue;
      bad.set(word, (bad.get(word) || 0) + 1);
    }
  }
  assert(!bad.size,
    `${bad.size} adjective form(s) still showing an ending: `
    + [...bad.entries()].map(([w, n]) => `${w} x${n}`).slice(0, 12).join(', '));
  console.log('        every inflected adjective in the bank is blanked');
});

console.log(`\n${passed} passed, ${failed} failed\n`);
if (failed) {
  for (const [n, m] of failures) console.log(`FAILED: ${n}\n  ${m}`);
  process.exit(1);
}

/* A sample of what the selector actually serves, for eyeballing. */
console.log('Sample session:\n');
for (const it of generateSession(freshState(), [], 6, mulberry32(Date.now() % 1e6))) {
  console.log('  ' + it.parts.map((p, k) => p + (it.blanks[k] ? '___' : '')).join(''));
  console.log('      ' + it.blanks.map(b =>
    `-${b.expected} ${b.cell.name}${b.hint ? ' (' + b.hint + ')' : ''}`).join('   ·   ') + '\n');
}
