# Adjektivendungen — German attributive adjective endings

One topic, 48 cells, 5,000 sentences holding 12,927 blanks, no server and
nothing fetched at runtime. The app ships its own sentence bank and proves every answer key by
looking it up in the three declension tables, which are typed into `data.js`
once.

Installable as a PWA: own icon, no browser bar, fully usable offline.

---

## What this version changed

| Before | Now |
|---|---|
| Sentences assembled at runtime from nouns, adjectives and frames | 4,984 ready-made sentences in `sentences.js` |
| Optional model-written sentences behind your own API key | removed entirely — `ai.js`, `pool.js`, `validate.js`, `probe.js` and `tests-ai.js` are gone |
| 36 cells (3 patterns × 3 cases × 4 genders) | 48 cells — the **genitive** is in |
| Weakness tracked on one axis | tracked on two: the grammatical cell **and** the kind of word in front of the adjective |
| — | **tap any word in a sentence for its English meaning** |
| One blank per sentence | **every** adjective the grammar inflects is blanked — 2.6 per sentence |

**If you are updating an existing checkout, delete these five files** — nothing
imports them any more:

```bash
git rm ai.js pool.js validate.js probe.js tests-ai.js
```

`icons/` is unchanged and is not part of this drop; keep the icons you already
have. The log now stores one row per blank rather than per sentence, so the app
reads `aet.attempts.v3` and leaves any older log alone.

---

## The sentence bank

`sentences.js` holds all 5,000 sentences and 12,927 blanks. A row looks like
this:

```js
[1, "Der aufmerksam~, hilfsbereit~ Kollege sucht überall dünn~ Hefte.", [
   ["e", 0, 0, 0], ["e", 0, 0, 0], ["e", 35, 5, 0]], 0]
//  ^ number   ^ "~" marks a removed ending      ^ per blank: answer, cell, category, hint
```

**Every adjective whose ending the grammar decides is blanked**, not only the
ones in a single phrase. That is the point of these sentences: most of them
carry two or three inflected phrases, and the phrases rarely agree. In the row
above, `aufmerksam` and `hilfsbereit` sit in a weak nominative masculine phrase
and `dünn` in a strong accusative plural one — three blanks, two different
answers, three separate lines in your log. Leaving any of them filled in would
hand over the answer next to it, and would waste the half of the sentence that
is already doing grammatical work.

So each blank is its own input and its own exercise: it has its own cell, its
own category and its own posterior. One sentence can move four cells at once.
The sentence counts as right only when every blank is.

What is deliberately *not* blanked is anything that takes no ending from case
or gender: predicative adjectives (`die Kinder sind müde`), adverbs (`am
besten`, `lange`), the indeclinables `rosa`, `lila` and `beige`, and city
adjectives like `Wiener`. Test 19 scans the whole bank and fails if anything
else is left showing an ending.

Coverage runs from 29 blanks in the thinnest cell (strong genitive neuter) to
708 in the fullest (weak accusative plural), against a floor of 25 that
`tests.js` enforces.

---

## How it works

**The app never decides an answer.** Every ending in `sentences.js` was looked
up in `WEAK`, `MIXED` or `STRONG` in `data.js` when the bank was built, and
test 3 recomputes all 12,927 of them from those tables on every run. Correctness
of every key in the app therefore reduces to correctness of three tables you
can check by eye in ten minutes.

**Only the ending is blank.** `Sie kocht mit heiß___ Wasser` isolates the one
thing being measured. Blanking the whole word would mix four failure modes —
not knowing the rule, not knowing the word, mistyping, missing an umlaut —
into a single wrong answer. The answer space is five ASCII strings, so the
checker is six lines and you never fight your keyboard.

**The gender hint, where nothing reveals the gender.** With no article in the
phrase, nothing shows that `Wasser` is neuter, so a gender gap would be
recorded as an ending gap. Those 446 blanks carry the dictionary article in
grey, next to the noun the blank belongs to. Each attempt records whether the hint was shown, so the
two populations never mix. It is a checkbox in Settings.

**Mastery is a Beta posterior**, updated as `α ← λα + c`, `β ← λβ + (1 − c)`
with `λ = 0.98`, which caps memory at roughly the last 50 attempts and lets a
cell you learned in week one drift back into the queue. Attempts with
`error_kind` of `empty` or `junk` are recorded but never scored, so a mis-key
never becomes evidence of a knowledge gap.

**Selection is Thompson sampling, inverted, on two axes.** One draw from each
of the 48 cell posteriors, take the lowest — that picks the grammar you are
worst at. Then one draw from each category posterior *available inside that
cell*, take the lowest — that picks the construction you are worst at. Then a
sentence at random from everything the bank holds for that pair; whatever else
that sentence happens to contain gets practised along the way. It favours
what you are bad at, still revisits strong cells through the tails, and
explores thin evidence because those posteriors are wide. No thresholds, no
exploration rate to tune.

The second axis earns its place: being solid on the dative row is not the same
as spotting that `sämtliche` is a der-word, that `viele` is not, or that a
participle declines like any other adjective. Test 14 drives a simulated
learner who fails exactly one cell and gets it right everywhere else; that cell
goes from a 2.1% share of the queue to roughly 18%.

**Tap any word for its meaning.** Every word in the sentence is a target:
tapping one opens its dictionary form, its part of speech and a short English
gloss — *der Kunde (pl. Kunden) · noun · customer*, *warten · verb · to wait*.
It works on the blanked word too, which is the one you are most likely to be
unsure about: `müd___` gives *müde — tired* and `Jugendlich___` gives
*der/die Jugendliche — young person*, because the stem a blank leaves behind
is in the glossary in its own right.

The glossary ships with the app in `glossary.js`: 1,395 entries behind 4,888
surface forms, covering **every word of all 4,984 sentences** — test 17 fails
the build if a single one would come up blank. Nothing is fetched, so it works
offline like the rest. Three details are worth knowing:

- **Articles say what they mark.** `dem` reads *the — dat. masc. · dat. neut.*,
  `der` reads *the — nom. masc. · dat. fem. · gen. fem. · gen. pl.* That is the
  input to the rule you are practising, not the answer to it.
- **Capitalisation is respected.** `Kranken` gives *der/die Kranke, the patient*,
  `kranken` gives the adjective. The two never collapse.
- **Indeclinable words say so.** `rosa` reads *pink — never takes an ending*,
  `Wiener` reads *Vienna (adjective, never inflected)*.

Words are tappable in the practice sentence, in the worked solution after a
wrong answer, and in the Mistakes list.

**The grid has the same shape as the grammar**, so you read weaknesses
structurally: a red column is a gender problem, a red row is a case problem, a
red table is a pattern problem. The categories sit underneath it as bars.

### The categories

| Category | What stands in front of the adjective |
|---|---|
| Definite article | der, die, das |
| der-words | dieser, jener, jeder, welcher, mancher, solcher, derselbe, derjenige |
| ein | ein, irgendein, so ein, was für ein, manch ein |
| kein | kein in all four cases |
| Possessives | mein, dein, sein, ihr, unser, euer, Ihr |
| No article | bare nouns, mass nouns, bare plurals |
| After a number | zwei, drei, vier … |
| Quantifiers | viele, einige, mehrere, wenige, ein paar, etliche |
| alle, beide | alle, beide, sämtliche — der-words, so weak endings |
| Comparative, superlative | größer, am größten, as attributes |
| Participles | lachend, gestohlen, frisch gebacken |
| Adjectives as nouns | der Bekannte, etwas Neues, alles Gute |
| Special cases | stem changes, measures, salutations, pronoun + adjective |

---

## Deploy to GitHub Pages

Pages serves over HTTPS, which is what Chrome requires before it will offer
"Install app".

```bash
# in this folder
git init -b main
git add .
git commit -m "Adjective endings trainer"
gh repo create adjektiv-trainer --public --source=. --push
# or: create the repo on github.com, then
#   git remote add origin https://github.com/YOU/adjektiv-trainer.git
#   git push -u origin main
```

Then: **repo → Settings → Pages → Source: Deploy from a branch → `main` / `/ (root)` → Save.**

A minute later the app is at `https://YOU.github.io/adjektiv-trainer/`.
Every path in the app is relative, so the subfolder is fine — no config needed.

### Installing it

Open that URL in Chrome. Either press the **Install** button in the top right
of the app, or use the install icon in the address bar (⊕), or ⋮ → *Cast, save
and share* → *Install page as app*. It then launches from the app drawer in its
own window, with no address bar, and works with the network off.

On an iPhone, Safari → Share → *Add to Home Screen*.

The whole app is about 860 KB — the sentence bank and the glossary are nearly
all of it — and GitHub Pages serves it gzipped at roughly 220 KB. It is cached once on install and
never fetched again.

### Updating it

Edit, commit, push. Bump `CACHE` in `sw.js` (`adjektivendungen-v10` → `-v11`)
and `APP_VERSION` in `app.js` whenever you change a file, so the old cache is
thrown away and the new worker takes over on the next launch. Settings shows
the build marker, so you can tell at a glance whether an installed copy is
still serving an older one.

---

## Run it locally

A service worker needs a real origin, so `file://` will not do:

```bash
python3 -m http.server 8000     # then open http://localhost:8000
```

`localhost` counts as a secure context, so install and offline both work there.

## Tests

```bash
node tests.js
```

Nineteen tests, all cheap, all able to fail:

| # | Assertion |
|---|---|
| 1 | The three declension tables match a grammar reference, landmark by landmark |
| 2 | All 48 cells exist, each with an ending from its own table and a real explanation |
| 3 | **Every one of the 4,984 answer keys, recomputed from the tables** |
| 4 | Every sentence reassembles from its blanks: capitalisation, punctuation, spacing, no markup, no blank mid-word |
| 5 | Sentence numbers unique, inside 1–5000, in document order |
| 6 | Coverage — every cell ≥ 25 sentences, every category ≥ 50, buckets add up |
| 7 | The gender hint appears only where nothing reveals the gender, and matches it |
| 8 | Every sentence points at a real section of the source document |
| 9 | Round trip — correct raises α, a wrong ending raises β, junk moves neither axis |
| 10 | Selection — a weak cell is drawn > 60% of the time over 1,000 draws |
| 11 | Selection — inside a cell, a weak category is drawn > 60% of the time |
| 12 | A session is 20 distinct sentences and never repeats a cell inside four |
| 13 | Sentences already answered do not come back while others remain |
| 14 | **End to end: a learner who fails one cell gets that cell ~18% of the time, against an even split of 2.1%** |
| 15 | State rebuild — replaying 400 attempts reproduces both axes exactly |
| 16 | Nothing starves: a cell whose sentences are all used up can still serve |
| 17 | **Every word of every sentence, blanked and filled, has an English gloss** |
| 18 | The glossary is well formed, and `Kranken` does not collapse into `kranken` |
| 19 | **No adjective is left with its ending on display anywhere in the bank** |

Tests 3, 14, 17 and 19 are the ones that matter. The first says the app cannot
teach you a wrong ending; the second says it actually spends your time where
you are weak; the third says no word you tap comes up blank; the fourth says no
sentence quietly shows you an answer it is about to ask for.

## Files

```
index.html     three screens
styles.css     no web fonts, so nothing to fetch offline
data.js        the three declension tables, 48 cells with explanations, 13 categories
sentences.js   5,000 sentences, 12,927 tagged blanks — the content of the app
glossary.js    English for every word that appears in them
engine.js      indexing, Beta update, two-axis Thompson selection, checking, storage
app.js         screens, keyboard and touch flow, settings, install prompt
tests.js       19 tests
sw.js          offline cache; bump CACHE when you change a file
manifest.json  name, icons, standalone display
icons/         192, 512, maskable 512, apple-touch 180 — unchanged, keep yours
```

## Your data

Everything stays in this browser profile. Settings has **Export** (a JSON file
of every attempt) and **Import**, which is also how you move your history to
another machine — the grid rebuilds from the log, so nothing is lost. The log
holds one row per blank: the sentence number, which blank it was, the cell, the
category, what you typed and how long you took, so a scoring change can be applied retroactively to everything you
have ever answered.

## After three weeks

The two queries that decide whether any of this was worth it. Open DevTools on
the app and run:

```js
const a = JSON.parse(localStorage['aet.attempts.v3'])
  .map(r => ({ts: r[0], num: r[1], bi: r[2], cell: r[3], topic: r[4], correct: r[7], kind: r[10]}));

// days used out of 21
new Set(a.filter(x => Date.parse(x.ts) > Date.now() - 21*864e5)
         .map(x => x.ts.slice(0,10))).size;

// accuracy week 1 vs week 3, strong cells only (cell index 32 and up)
['wk1','wk3'].map(p => {
  const s = a.filter(x => x.cell >= 32 && x.kind !== 'junk' && x.kind !== 'empty' &&
    (p === 'wk1' ? Date.parse(x.ts) < Date.now()-14*864e5
                 : Date.parse(x.ts) >= Date.now()-7*864e5));
  return [p, s.length, s.filter(x => x.correct).length / (s.length || 1)];
});
```

14+ days and accuracy moved: extend it — verb position in subordinate clauses
through the same two-axis selector. Under 7 days: that is the honest answer,
found for a weekend instead of six months.
