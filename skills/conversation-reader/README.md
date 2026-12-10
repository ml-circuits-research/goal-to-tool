# Experimental source-grounded polar reader

This optional reader answers a narrow set of affirmative yes/no questions
about one supplied text. It returns `yes`, `no`, or `unknown`. Both answers
require exact subject and object mentions in one admissible clause.
A negative answer requires explicit source negation. A third-person
pronoun can carry the subject of the immediately previous verified
answer in the same active reading source.

The 24,806-parameter model classifies the masked intervening phrase
as location, composition, containment, membership, classification,
or unrelated. Entity names, source identities, answers and question
labels never enter the model. Deterministic checks reject missing or
reversed mentions, some scope and hedging patterns, and competing
explicit polarities on the same anchored pair. The reader returns
the exact selected UTF-16 span, source ID and relation score; this
score is a classifier output, with no claim of calibrated truth
probability.

```js
import {
  createReadingSource, createConversationReader, loadConversationReaderZip
} from './index.mjs';

const readingSource = createReadingSource();
const source = await readingSource.set(
  'The Amber panel is composed of glass. The Amber panel is not made of steel.'
);
const response = await fetch('./conversation-reader.zip');
const model = await loadConversationReaderZip(await response.arrayBuffer());
const reader = createConversationReader({readingSource, model});
reader.answer({text: 'Is the Amber panel made of glass?', sourceId: source.id, turn: 1});
reader.answer({text: 'Is it made of steel?', sourceId: source.id, turn: 2});
```

Use monotonic user-turn numbers and the active source ID on every call.
Call `reset()` on any sequence discontinuity or when discarding a result.
This reader uses the immediately previous verified subject as a bounded
dialogue convention. It does not resolve competing implicit antecedents,
indirect quotations, or all exceptions and subclauses. Source exactness
alone cannot prove that the reader interpreted every grammatical relation
correctly. The workbench does not enable it.

## Frozen evidence and results

The [protocol](PROTOCOL.md) uses 6,510 independently generated masked clauses
from 720 procedural source groups. The training, development and test splits
use different entity anchors and exact predicate realizations. No standard QA
benchmark or its archive entered generation, fitting or calibration. The
two natural audits contain credited short government excerpts and newly
authored questions. The data derives from USGS, NPS, NOAA Fisheries and NASA
public-domain materials; source URLs and credits are included per record.
[First audit](natural-audit.sop), [second audit](second-audit.sop),
[USGS reuse policy](https://www.usgs.gov/faqs/are-usgs-reportspublications-copyrighted).

Initially the neural threshold sweep failed the 98% development precision
floor. The best tested setting reached 94.94% precision. Development errors
included opposite explicit polarities with identical subject and object
anchors when only one clause received a strong relation score. The added
conflict veto rejects the pair before classification. Without refitting,
threshold 0.70 then achieved 169/169 verified development emissions.
The following audit used another 240 synthetic groups and a separately frozen
six-source natural audit. The naming audit caught one repeated short hash
before the new audit was scored. Its independent names use longer hashes.

| Fresh audit method | Synthetic turns correct | Correct exact-cited emissions | Unsupported synthetic turns falsely answered | Natural turns correct |
| --- | ---: | ---: | ---: | ---: |
| Anchor-only shortcut | 626/720 | 365/459 | 94/355 | 9/12 |
| Exact lexical | 355/720 | 0/0 | 0/355 | 7/12 |
| Trained linear | 620/720 | 266/267 | 1/355 | 9/12 |
| Trained neural | 652/720 | 298/299 | 1/355 | 9/12 |

The neural model answered 167/196 supported affirmative turns and 131/169
explicit contradictions, abstained correctly on 354/355 unknown turns, and
scored 292/325 on pronoun turns using its actual previous emissions. The
three 9/12 natural routes each cited two answers and emitted none on unknown
controls; source-macro accuracy was 75%. The exact lexical comparator issued
no answers in this fresh natural sample. The natural audit is too small to
establish meaningful differences among the tied methods.

On replay of the original synthetic cohort, the frozen guard and neural
model scored 675/720 with 358/358 correct cited emissions and zero unknown
false answers. Its original natural audit replay scored 11/15 with four
supported emissions, tied with anchor-only and trained linear. This is
regression evidence after changing the conflict policy. The strongest
demonstrated benefits are synthetic relation matching and explicit
abstention; natural licensed-language coverage remains limited.

## Model and reproduction

The deterministic archive is 101,206 bytes. SHA-256
`623b08f704abbc637297f1bff47846ba11c8f62d94893525b5bc355925d174b3`.
The fresh synthetic audit SHA-256 is
`3f9143992d35d3b67395922c73c118f5cb4577504cafa0de755dcb8b8aa68029`.
The training record SHA-256 is
`c5ea7a28af70ce628b52a365116cac6f37570cad032bcc4ac01f30ea1f40f256`.
The evaluation checks Python/JavaScript numerical parity. The actual ZIP
loaded and resolved an affirmative answer and a negative follow-up in
Chromium. Mean Node answer time was around 0.042 ms per fresh synthetic turn
on this host, excluding source loading and any host NLU.

```sh
experiment=$(mktemp -d)
node skills/conversation-reader/prepare.mjs "$experiment/train.json"
python skills/conversation-reader/train.py "$experiment/train.json" "$experiment"
node skills/conversation-reader/evaluate.mjs "$experiment"
node skills/conversation-reader/evaluate.mjs "$experiment" --conflict-audit
node --test skills/conversation-reader/reader.test.mjs
```
