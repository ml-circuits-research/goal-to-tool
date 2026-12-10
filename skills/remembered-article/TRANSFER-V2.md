# Confirmed-article follow-ups, second Node transfer

**Keep the first version opt-in. Do not promote this revision.** The revised option recovered one clearly supported answer but also emitted a new wrong answer with the correct article. The cited sentence credits Sara Shepard as author of the books that inspired *Pretty Little Liars*. It does not identify the TV series' author. The scoped verifier had associated a nested authorship phrase with the lead's subject. This failure calls for explicit ownership fidelity across relation verification.

| Outcome | Off | Revised opt-in |
|---|---:|---:|
| Exact article confirmed | 52/73 | 52/73 |
| Correct answer with confirmed citation on clearly supported inputs | 0/29 | 1/29 |
| Wrong answers with the confirmed citation | 0 | 1 |
| Wrong or unsupported answers with a different citation | 5 | 2 |
| Off-topic answers on counterfactuals | 2/30 | 0/30 |
| Clarifications | 5 | 5 |

Fifteen response changes were wording differences between two abstentions. Five changed whether the system supplied an answer.

- *The Silmarillion* gained a supported J. R. R. Tolkien answer with an exact article citation.
- *Pretty Little Liars* gained the wrong Sara Shepard answer described above.
- *Imereti* on a supported capital-city request stopped instead of returning “architecture” from the generic *Capital* article.
- *ChuChu* on an unsupported authorship request and *Fagun* on an unsupported translation request stopped instead of returning unrelated people. The paired table gives the exact prompts and outputs.

In the 29 clearly supported cases, seven did not confirm the intended article, eight took another semantic plan first, six confirmed but failed contextual projection, and eight invoked the scoped chain. Of those eight, one produced the correct answer and seven stopped. Across the whole panel, 20 invoked the scoped chain, including eight counterfactuals. None of those eight counterfactuals produced an answer.

Both arms ran the same Node host and toolkit with only the option flag changed. The host is `a1a0410`, toolkit `02c83bb`. All 47 host tests and 12 focused toolkit tests passed. The initial [110-title study](TRANSFER.md) is separate. This seed-ranked confirmation excludes all initial article IDs and subjects. Its SHA-256 is `cb8336758739880cd5444ac387baaac482f6f4ce11b0546d4afc2af78a9aba31`. It contains 73 pairs. The initial target was 77, but just three eligible translator-stratum records remained after excluding the first study's articles. The panel comprises 43 automatically witnessed candidates and 30 relation counterfactuals. A source-only adjudication excluded 14 witnessed cases from the strict subset for weaker evidence or imperfect subject ownership. No grounding code changed after the confirmation run began. Raw paired traces are under `/tmp/articles-reference-confirmation/final/` on the evaluation machine.

The source leads come from Simple English Wikipedia contributors, snapshot `20231101.simple`, under CC BY-SA 3.0. [Pinned corpus](https://huggingface.co/datasets/wikimedia/wikipedia/tree/3e1f92c331f318af862b87e2319ed5dc26d80f5d/20231101.simple) [License](https://creativecommons.org/licenses/by-sa/3.0/)

## Paired results

All unquoted dispositions indicate abstention or clarification. For visible answers, the accompanying link is the actual cited article. An automatically witnessed sample with a nonmatching or contingent witness is labeled weak. An absent lexical witness on a counterfactual tests source-specific abstention and does not assert that the property has no factual answer elsewhere.

| Row | Intended article | Prompt | Evidence class | Off | Revised opt-in | Scoped calls |
|---|---|---|---|---|---|---:|

| 0 | [Young Guns II](https://simple.wikipedia.org/wiki/Young%20Guns%20II) | Who was its producer? | Supported | Abstained | Abstained | 4 |
| 1 | [Fall Guys](https://simple.wikipedia.org/wiki/Fall%20Guys) | Who published it? | Supported | Abstained | Abstained | 4 |
| 2 | [Obaman oppivuosi](https://simple.wikipedia.org/wiki/Obaman%20oppivuosi) | What is its publisher? | Supported | Abstained | Abstained | 0 |
| 3 | [The Silmarillion](https://simple.wikipedia.org/wiki/The%20Silmarillion) | Who wrote it? | Supported | Abstained | J. R. R. Tolkien — [citation](https://simple.wikipedia.org/wiki/The%20Silmarillion) | 3 |
| 4 | [Hamid Karzai International Airport](https://simple.wikipedia.org/wiki/Hamid%20Karzai%20International%20Airport) | What is its former name? | Supported | Abstained | Abstained | 0 |
| 5 | [The Bad Guys](https://simple.wikipedia.org/wiki/The%20Bad%20Guys) | Who produced it? | Weak | Abstained | Abstained | 0 |
| 6 | [The Long Farewell](https://simple.wikipedia.org/wiki/The%20Long%20Farewell) | Who was its director? | Supported | Abstained | Abstained | 4 |
| 7 | [Patch Adams (movie)](https://simple.wikipedia.org/wiki/Patch%20Adams%20%28movie%29) | What is its director? | Supported | Abstained | Abstained | 0 |
| 8 | [Super 8 (movie)](https://simple.wikipedia.org/wiki/Super%208%20%28movie%29) | Who directed it? | Supported | Abstained | Abstained | 0 |
| 9 | [Slumdog Millionaire](https://simple.wikipedia.org/wiki/Slumdog%20Millionaire) | Who directed it? | Supported | Abstained | Abstained | 4 |
| 10 | [High Society Blues](https://simple.wikipedia.org/wiki/High%20Society%20Blues) | Who produced it? | Counterfactual | Abstained | Abstained | 4 |
| 11 | [Planet Dinosaur](https://simple.wikipedia.org/wiki/Planet%20Dinosaur) | Who was its producer? | Supported | Abstained | Abstained | 0 |
| 12 | [A Star Is Born (2018 movie)](https://simple.wikipedia.org/wiki/A%20Star%20Is%20Born%20%282018%20movie%29) | Who was its producer? | Counterfactual | Abstained | Abstained | 0 |
| 13 | [Green Light](https://simple.wikipedia.org/wiki/Green%20Light) | Who produced it? | Weak | Abstained | Abstained | 4 |
| 14 | [Hotel Transylvania](https://simple.wikipedia.org/wiki/Hotel%20Transylvania) | What is its director? | Counterfactual | Abstained | Abstained | 0 |
| 15 | [The Beyond](https://simple.wikipedia.org/wiki/The%20Beyond) | Who produced it? | Counterfactual | Abstained | Abstained | 0 |
| 16 | [Solidarity](https://simple.wikipedia.org/wiki/Solidarity) | Who was its publisher? | Weak | Nautilus — [citation](https://simple.wikipedia.org/wiki/Nautilus%20%28counterculture%20publisher%29) | Nautilus — [citation](https://simple.wikipedia.org/wiki/Nautilus%20%28counterculture%20publisher%29) | 0 |
| 17 | [JoJo's Bizarre Adventure](https://simple.wikipedia.org/wiki/JoJo%27s%20Bizarre%20Adventure) | Who directed it? | Counterfactual | Abstained | Abstained | 0 |
| 18 | [Pretty Little Liars](https://simple.wikipedia.org/wiki/Pretty%20Little%20Liars) | Who is its author? | Weak | Abstained | Sara Shepard — [citation](https://simple.wikipedia.org/wiki/Pretty%20Little%20Liars) | 3 |
| 19 | [Amahl and the Night Visitors](https://simple.wikipedia.org/wiki/Amahl%20and%20the%20Night%20Visitors) | Who wrote it? | Supported | Abstained | Abstained | 0 |
| 20 | [Oksana Shachko](https://simple.wikipedia.org/wiki/Oksana%20Shachko) | Who published it? | Weak | Abstained | Abstained | 0 |
| 21 | [Cameo Kirby](https://simple.wikipedia.org/wiki/Cameo%20Kirby) | Who is its author? | Weak | Abstained | Abstained | 0 |
| 22 | [Imereti](https://simple.wikipedia.org/wiki/Imereti) | What is its capital? | Supported | architecture — [citation](https://simple.wikipedia.org/wiki/Capital) | Abstained | 6 |
| 23 | [Dave Ulliott](https://simple.wikipedia.org/wiki/Dave%20Ulliott) | What is its nickname? | Supported | Abstained | Abstained | 0 |
| 24 | [Ninety-Five Theses](https://simple.wikipedia.org/wiki/Ninety-Five%20Theses) | Who edited it? | Counterfactual | Abstained | Abstained | 0 |
| 25 | [Otago](https://simple.wikipedia.org/wiki/Otago) | What is its largest city? | Supported | Kansas City — [citation](https://simple.wikipedia.org/wiki/Kansas%20City%2C%20Kansas) | Kansas City — [citation](https://simple.wikipedia.org/wiki/Kansas%20City%2C%20Kansas) | 0 |
| 26 | [Energy transition](https://simple.wikipedia.org/wiki/Energy%20transition) | Who is its author? | Counterfactual | Abstained | Abstained | 0 |
| 27 | [Volvo C30](https://simple.wikipedia.org/wiki/Volvo%20C30) | Who was its director? | Counterfactual | Abstained | Abstained | 4 |
| 28 | [Loire-Atlantique](https://simple.wikipedia.org/wiki/Loire-Atlantique) | Which city is its capital? | Supported | Abstained | Abstained | 0 |
| 29 | [Anambra State](https://simple.wikipedia.org/wiki/Anambra%20State) | Which city is its capital? | Supported | Abstained | Abstained | 0 |
| 30 | [Caesarion](https://simple.wikipedia.org/wiki/Caesarion) | What nickname does it have? | Supported | Abstained | Abstained | 0 |
| 31 | [The Internationale](https://simple.wikipedia.org/wiki/The%20Internationale) | What is its editor? | Counterfactual | Abstained | Abstained | 4 |
| 32 | [National anthem of Mongolia](https://simple.wikipedia.org/wiki/National%20anthem%20of%20Mongolia) | Who was its editor? | Counterfactual | Abstained | Abstained | 0 |
| 33 | [Bangalore](https://simple.wikipedia.org/wiki/Bangalore) | What is its official name? | Supported | Abstained | Abstained | 0 |
| 34 | [ChuChu](https://simple.wikipedia.org/wiki/ChuChu) | What is its author? | Counterfactual | Hugh Walter Gilbert Cook — [citation](https://simple.wikipedia.org/wiki/Hugh%20Cook%20%28science%20fiction%20author%29) | Abstained | 6 |
| 35 | [Niari Department](https://simple.wikipedia.org/wiki/Niari%20Department) | What is its capital? | Supported | Abstained | Abstained | 0 |
| 36 | [Pailin province](https://simple.wikipedia.org/wiki/Pailin%20province) | Which city is its largest city? | Counterfactual | Abstained | Abstained | 0 |
| 37 | [Prime Minister's Questions](https://simple.wikipedia.org/wiki/Prime%20Minister%27s%20Questions) | What was its official name? | Supported | Abstained | Abstained | 0 |
| 38 | [Darragh Ennis](https://simple.wikipedia.org/wiki/Darragh%20Ennis) | What is its nickname? | Supported | Abstained | Abstained | 0 |
| 39 | [My Street](https://simple.wikipedia.org/wiki/My%20Street) | What is its author? | Counterfactual | Clarified | Clarified | 0 |
| 40 | [Kiribati](https://simple.wikipedia.org/wiki/Kiribati) | Which city is its largest city? | Counterfactual | Abstained | Abstained | 0 |
| 41 | [Bimini](https://simple.wikipedia.org/wiki/Bimini) | Which city is its largest city? | Counterfactual | Abstained | Abstained | 0 |
| 42 | [Seiko Matsuda](https://simple.wikipedia.org/wiki/Seiko%20Matsuda) | What nickname does it have? | Weak | Abstained | Abstained | 0 |
| 43 | [Mohamud Muse Hersi](https://simple.wikipedia.org/wiki/Mohamud%20Muse%20Hersi) | What is it officially called? | Counterfactual | Clarified | Clarified | 0 |
| 44 | [William Adelin](https://simple.wikipedia.org/wiki/William%20Adelin) | What was its official name? | Counterfactual | Abstained | Abstained | 0 |
| 45 | [Central Sulawesi](https://simple.wikipedia.org/wiki/Central%20Sulawesi) | What is its largest city? | Supported | Abstained | Abstained | 0 |
| 46 | [Dyango](https://simple.wikipedia.org/wiki/Dyango) | What was its official name? | Counterfactual | Abstained | Abstained | 0 |
| 47 | [Uruguay](https://simple.wikipedia.org/wiki/Uruguay) | Which city is its largest city? | Supported | Abstained | Abstained | 0 |
| 48 | [Dangriga](https://simple.wikipedia.org/wiki/Dangriga) | What was it formerly called? | Supported | Clarified | Clarified | 0 |
| 49 | [1978 Asian Games](https://simple.wikipedia.org/wiki/1978%20Asian%20Games) | What is its official name? | Supported | Abstained | Abstained | 0 |
| 50 | [Health Services (constituency)](https://simple.wikipedia.org/wiki/Health%20Services%20%28constituency%29) | What was its former name? | Supported | Abstained | Abstained | 0 |
| 51 | [EA Canada](https://simple.wikipedia.org/wiki/EA%20Canada) | What was its former name? | Weak | Abstained | Abstained | 0 |
| 52 | [Lake Turkana](https://simple.wikipedia.org/wiki/Lake%20Turkana) | What was its nickname? | Counterfactual | Abstained | Abstained | 4 |
| 53 | [Mount Harriet](https://simple.wikipedia.org/wiki/Mount%20Harriet) | What is its nickname? | Counterfactual | Abstained | Abstained | 0 |
| 54 | [Mississippi River](https://simple.wikipedia.org/wiki/Mississippi%20River) | Which is its biggest city? | Weak | Abstained | Abstained | 0 |
| 55 | [Saga Prefecture](https://simple.wikipedia.org/wiki/Saga%20Prefecture) | What was its nickname? | Counterfactual | Abstained | Abstained | 4 |
| 56 | [Bairavaa](https://simple.wikipedia.org/wiki/Bairavaa) | Who was its editor? | Weak | Abstained | Abstained | 0 |
| 57 | [1958 Asian Games](https://simple.wikipedia.org/wiki/1958%20Asian%20Games) | What is it officially called? | Supported | Clarified | Clarified | 0 |
| 58 | [North Dakota](https://simple.wikipedia.org/wiki/North%20Dakota) | Which city is its capital? | Counterfactual | Abstained | Abstained | 0 |
| 59 | [Vojvodina](https://simple.wikipedia.org/wiki/Vojvodina) | What is its capital? | Counterfactual | Abstained | Abstained | 0 |
| 60 | [1984 Winter Olympics](https://simple.wikipedia.org/wiki/1984%20Winter%20Olympics) | What nickname does it have? | Counterfactual | Clarified | Clarified | 0 |
| 61 | [National Security Advisor (United States)](https://simple.wikipedia.org/wiki/National%20Security%20Advisor%20%28United%20States%29) | What nickname does it have? | Counterfactual | Abstained | Abstained | 0 |
| 62 | [Waikato](https://simple.wikipedia.org/wiki/Waikato) | What is its capital city? | Counterfactual | Abstained | Abstained | 0 |
| 63 | [Parliament of Pakistan](https://simple.wikipedia.org/wiki/Parliament%20of%20Pakistan) | What is its nickname? | Counterfactual | Abstained | Abstained | 4 |
| 64 | [Cat Daddies](https://simple.wikipedia.org/wiki/Cat%20Daddies) | What is its editor? | Supported | Abstained | Abstained | 4 |
| 65 | [Guzheng](https://simple.wikipedia.org/wiki/Guzheng) | What is its editor? | Weak | Abstained | Abstained | 0 |
| 66 | [The Left Hand of Darkness](https://simple.wikipedia.org/wiki/The%20Left%20Hand%20of%20Darkness) | Who was its translator? | Weak | Abstained | Abstained | 4 |
| 67 | [Argus-Courier](https://simple.wikipedia.org/wiki/Argus-Courier) | What is its editor? | Supported | Abstained | Abstained | 3 |
| 68 | [Goetia](https://simple.wikipedia.org/wiki/Goetia) | What is its translator? | Counterfactual | Abstained | Abstained | 0 |
| 69 | [The Guardian](https://simple.wikipedia.org/wiki/The%20Guardian) | Who was its translator? | Counterfactual | Abstained | Abstained | 0 |
| 70 | [Fagun](https://simple.wikipedia.org/wiki/Fagun) | Who was its translator? | Counterfactual | František Salzer — [citation](https://simple.wikipedia.org/wiki/Franti%C5%A1ek%20Salzer) | Abstained | 6 |
| 71 | [Kanephoros](https://simple.wikipedia.org/wiki/Kanephoros) | What is its translator? | Weak | Abstained | Abstained | 0 |
| 72 | [Thucydides](https://simple.wikipedia.org/wiki/Thucydides) | What is its translator? | Weak | Abstained | Abstained | 5 |
