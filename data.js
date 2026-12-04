/* data.js — the grammar the app knows.
 *
 * Three declension patterns x four cases x four genders/numbers = 48 cells.
 * The tables below are typed in once from a grammar reference. Nothing in the
 * app computes an ending: every answer key in sentences.js was looked up here
 * when the sentence was built, and tests.js checks all of them against these
 * tables on every run. Correctness of the whole app therefore reduces to
 * correctness of WEAK, MIXED and STRONG, which you can verify by eye in about
 * ten minutes.
 */

/* ---------------------------------------------------------------------------
 * The three patterns.
 * ------------------------------------------------------------------------ */
export const WEAK = {
  nom: { m: 'e',  f: 'e',  n: 'e',  pl: 'en' },
  akk: { m: 'en', f: 'e',  n: 'e',  pl: 'en' },
  dat: { m: 'en', f: 'en', n: 'en', pl: 'en' },
  gen: { m: 'en', f: 'en', n: 'en', pl: 'en' },
};
export const MIXED = {
  nom: { m: 'er', f: 'e',  n: 'es', pl: 'en' },
  akk: { m: 'en', f: 'e',  n: 'es', pl: 'en' },
  dat: { m: 'en', f: 'en', n: 'en', pl: 'en' },
  gen: { m: 'en', f: 'en', n: 'en', pl: 'en' },
};
export const STRONG = {
  nom: { m: 'er', f: 'e',  n: 'es', pl: 'e'  },
  akk: { m: 'en', f: 'e',  n: 'es', pl: 'e'  },
  dat: { m: 'em', f: 'er', n: 'em', pl: 'en' },
  gen: { m: 'en', f: 'er', n: 'en', pl: 'er' },
};
export const PATTERNS = { weak: WEAK, mixed: MIXED, strong: STRONG };

export const CASES = ['nom', 'akk', 'dat', 'gen'];
export const GENDERS = ['m', 'f', 'n', 'pl'];
export const PATTERN_KEYS = ['weak', 'mixed', 'strong'];

/* The dictionary article, shown in grey when nothing in the phrase reveals the
   noun's gender. */
export const HINT_ARTICLE = { m: 'der', f: 'die', n: 'das', pl: 'die' };

/* ---------------------------------------------------------------------------
 * Labels.
 * ------------------------------------------------------------------------ */
export const PATTERN_LABEL = {
  weak:   { name: 'Weak',   after: 'after der, dieser, jeder, alle, beide …' },
  mixed:  { name: 'Mixed',  after: 'after ein, kein, mein, dein, sein, ihr, unser, euer' },
  strong: { name: 'Strong', after: 'nothing inflected in front: no article, a number, viele, einige …' },
};
export const CASE_LABEL = { nom: 'nominative', akk: 'accusative', dat: 'dative', gen: 'genitive' };
export const CASE_SHORT = { nom: 'Nom.', akk: 'Akk.', dat: 'Dat.', gen: 'Gen.' };
export const GENDER_LABEL = { m: 'masc.', f: 'fem.', n: 'neut.', pl: 'plural' };

/* ---------------------------------------------------------------------------
 * Why this ending. Shown whenever an answer is wrong.
 * ------------------------------------------------------------------------ */
const EXPLAIN = {
  'weak|nom|m':  'der already shows masculine nominative, so the adjective adds nothing: weak -e.',
  'weak|nom|f':  'die carries the gender and the case. The adjective stays weak: -e.',
  'weak|nom|n':  'das has done the work. Neuter nominative after a der-word is weak -e.',
  'weak|nom|pl': 'Plural after a der-word is -en in every case, the nominative included.',
  'weak|akk|m':  'den is the one definite form that changes in the accusative, and the adjective follows it to -en.',
  'weak|akk|f':  'Feminine looks identical in nominative and accusative: die, and a weak -e.',
  'weak|akk|n':  'Neuter accusative equals neuter nominative: das, and a weak -e.',
  'weak|akk|pl': 'Plural after a der-word is -en in every case.',
  'weak|dat|m':  'dem marks the dative clearly, so the adjective is weak. The whole dative row is -en.',
  'weak|dat|f':  'der here is dative feminine, not nominative masculine. Either way the adjective is -en.',
  'weak|dat|n':  'dem again. The entire dative row of the weak pattern is -en.',
  'weak|dat|pl': 'den plus -en, and the noun itself takes an extra -n in the dative plural.',
  'weak|gen|m':  'des marks the genitive and the noun adds -s or -es, so the adjective stays weak: -en.',
  'weak|gen|f':  'der is genitive feminine here. The whole genitive row of the weak pattern is -en.',
  'weak|gen|n':  'des again, with -s or -es on the noun. The adjective is weak -en.',
  'weak|gen|pl': 'der plus -en: every genitive after a der-word is -en.',

  'mixed|nom|m':  'ein has no ending here, so it cannot show masculine nominative. The adjective borrows the strong -er.',
  'mixed|nom|f':  'eine already marks feminine, so the adjective falls back to weak -e.',
  'mixed|nom|n':  'Bare ein cannot tell neuter from masculine, so the adjective carries the strong -es.',
  'mixed|nom|pl': 'keine, meine and the rest show the plural, so the adjective is weak -en. (ein itself has no plural.)',
  'mixed|akk|m':  'einen marks the masculine accusative, so the adjective goes weak: -en.',
  'mixed|akk|f':  'eine, feminine, in the nominative and the accusative alike: weak -e.',
  'mixed|akk|n':  'Neuter accusative equals neuter nominative, and bare ein shows nothing, so the adjective takes -es.',
  'mixed|akk|pl': 'Plural after an ein-word is -en in every case.',
  'mixed|dat|m':  'einem shows the dative, so the adjective is weak. The mixed dative row is all -en.',
  'mixed|dat|f':  'einer is dative feminine here, and the adjective follows weakly: -en.',
  'mixed|dat|n':  'einem again. Mixed and weak are identical everywhere in the dative.',
  'mixed|dat|pl': 'keinen, meinen plus -en, and the noun takes its dative plural form.',
  'mixed|gen|m':  'eines marks the genitive and the noun adds -s or -es, so the adjective is weak -en.',
  'mixed|gen|f':  'einer is genitive feminine here. The mixed genitive row is all -en.',
  'mixed|gen|n':  'eines again, with -s or -es on the noun. The adjective is -en.',
  'mixed|gen|pl': 'meiner, keiner plus -en: the genitive plural after an ein-word is -en.',

  'strong|nom|m':  'Nothing in front carries the case, so the adjective takes the der-signal itself: -er.',
  'strong|nom|f':  'With no der-word the adjective carries the feminine signal, which is -e.',
  'strong|nom|n':  'Nothing in front shows the gender, so the adjective takes the das-signal: -es.',
  'strong|nom|pl': 'Bare plural is -e, not -en. This is the one plural slot in the whole system that is not -en.',
  'strong|akk|m':  'The adjective carries the den-signal: masculine accusative is -en.',
  'strong|akk|f':  'Feminine does not change between nominative and accusative, so it is -e again.',
  'strong|akk|n':  'Neuter accusative equals neuter nominative: -es, the das-signal.',
  'strong|akk|pl': 'Bare plural accusative is -e, matching the bare plural nominative.',
  'strong|dat|m':  'Nothing in front shows the dative, so the adjective carries it: masculine dative is -em.',
  'strong|dat|f':  'Dative feminine is -er, the der-signal. This is the cell most often confused with masculine nominative.',
  'strong|dat|n':  'Nothing in front shows the dative, so the adjective carries it: neuter dative is -em.',
  'strong|dat|pl': 'Bare dative plural is -en, and the noun takes its dative -n as well.',
  'strong|gen|m':  'The trap: genitive masculine is -en, not -es. The noun already carries the -s, so the adjective does not repeat it.',
  'strong|gen|f':  'Genitive feminine is -er, exactly like the dative feminine.',
  'strong|gen|n':  'The trap: genitive neuter is -en, not -es. The -s sits on the noun instead.',
  'strong|gen|pl': 'Bare genitive plural is -er, the der-signal: die Qualität guter Weine.',
};

/* ---------------------------------------------------------------------------
 * The 48 cells, built from the tables above so a cell's ending can never
 * drift from the pattern it belongs to.
 * ------------------------------------------------------------------------ */
export const CELL_LIST = [];
for (const pattern of PATTERN_KEYS) {
  for (const kasus of CASES) {
    for (const gn of GENDERS) {
      const key = `${pattern}|${kasus}|${gn}`;
      CELL_LIST.push({
        key, pattern, kasus, gn,
        ending: PATTERNS[pattern][kasus][gn],
        explanation: EXPLAIN[key],
        name: `${PATTERN_LABEL[pattern].name.toLowerCase()} ${CASE_LABEL[kasus]} ${GENDER_LABEL[gn]}`,
      });
    }
  }
}
export const CELL_BY_KEY = new Map(CELL_LIST.map(c => [c.key, c]));

/* ---------------------------------------------------------------------------
 * Topics — the second axis. The cell says which ending the grammar demands;
 * the topic says what kind of word stood in front of the adjective, which is
 * what a learner actually has to recognise before the cell is even decidable.
 * ------------------------------------------------------------------------ */
export const TOPIC_LIST = [
  { key: 'def',        name: 'Definite article',   detail: 'der, die, das' },
  { key: 'derwort',    name: 'der-words',          detail: 'dieser, jener, jeder, welcher, mancher, solcher, derselbe, derjenige' },
  { key: 'ein',        name: 'ein',                detail: 'ein, irgendein, so ein, was für ein, manch ein' },
  { key: 'kein',       name: 'kein',               detail: 'kein in all four cases' },
  { key: 'poss',       name: 'Possessives',        detail: 'mein, dein, sein, ihr, unser, euer, Ihr' },
  { key: 'null',       name: 'No article',         detail: 'bare nouns, mass nouns, bare plurals' },
  { key: 'zahl',       name: 'After a number',     detail: 'zwei, drei, vier … + strong endings' },
  { key: 'quant',      name: 'Quantifiers',        detail: 'viele, einige, mehrere, wenige, ein paar, etliche' },
  { key: 'alle',       name: 'alle, beide',        detail: 'alle, beide, sämtliche — der-words, so weak endings' },
  { key: 'steigerung', name: 'Comparative, superlative', detail: 'größer, am größten — as attributes' },
  { key: 'partizip',   name: 'Participles',        detail: 'lachend, gestohlen, frisch gebacken' },
  { key: 'subst',      name: 'Adjectives as nouns', detail: 'der Bekannte, etwas Neues, alles Gute' },
  { key: 'sonder',     name: 'Special cases',      detail: 'stem changes, measures, salutations, pronoun + adjective' },
];
export const TOPIC_BY_KEY = new Map(TOPIC_LIST.map(t => [t.key, t]));
