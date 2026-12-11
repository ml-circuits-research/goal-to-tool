# Fixed semantic retrieval results

## Free generation

The local model accounted for all 14,127 property records. Only 1,287 produced a question that met the fixed format, and 12,840 were rejected. Replays on training records showed frequent omission or spelling out of the subject placeholder. Only 17 of 320 frozen confirmation records produced usable questions. The blind audit considered all 17. It found 11 faithful, five with meaning changes and one unclear. Examples of drift include dropping the publication scope of an abbreviation, substituting a containing region for the region itself, and adding a claim of primacy absent from the source. [Protocol](PROTOCOL.md)

Each result cell reports top one / five / twelve. The full-source lexical and fixed MiniLM methods each searched all published metadata. The optional datatype is supplied from the source and cannot be assumed to be available from ordinary readings.

| Condition | Frozen / executed | Lexical origin | MiniLM origin | Lexical native attestation | MiniLM native attestation |
| --- | ---: | ---: | ---: | ---: | ---: |
| All generated requests | 320 / 17 | 5 / 8 / 9 | 15 / 17 / 17 | 5 / 8 / 9 | 16 / 17 / 17 |
| Source type supplied | 156 / 9 | 5 / 6 / 7 | 9 / 9 / 9 | 5 / 6 / 7 | 9 / 9 / 9 |
| No type supplied | 164 / 8 | 0 / 2 / 2 | 6 / 8 / 8 | 0 / 2 / 2 | 7 / 8 / 8 |
| No exact source heading copied | 3 / 3 | 0 / 1 / 1 | 2 / 3 / 3 | 0 / 1 / 1 | 2 / 3 / 3 |
| Blindly judged faithful | 11 / 11 | 4 / 6 / 7 | 10 / 11 / 11 | 4 / 6 / 7 | 11 / 11 / 11 |
| Literal controls | 320 / 320 | 317 / 320 / 320 | 317 / 320 / 320 | 320 / 320 / 320 | 320 / 320 / 320 |

Origin denotes the generating source property. Native attestation can also count a different property that independently attests the same source spelling. Across both arms, the native eligibility and read replay checked 6,645 proposals, of which 6,303 remained unattested. Lack of a witness supplies no negative fact. None of these metrics is final-answer accuracy or evidence that a retrieved alias establishes a semantic role.

The complete source has 10,783 external identifiers, 1,865 entity-valued properties and 1,479 other datatypes. The 320 confirmation properties contain 270, 28 and 22 in these groups, respectively. The 11 blindly judged faithful questions contain six, four and one. This distribution limits transfer to everyday graph questions even before checking language coverage.

All 53,228 lexical fields were represented by 53,228 vectors, with no extra long-field chunks required. The 79 MiB exact CPU index took 71.6 seconds on four threads to create. After opening the cache, encoding the 337 queries took 0.42 seconds and exact search took 0.29 seconds. These are batch CPU measurements. The free-generation study is too small and too concentrated in copied headings to justify a production change or ranker fit. The separately frozen grammar-controlled follow-up follows below.

The free-generation JSONL SHA-256 is `d301934c107926ff111244ec27ed1862f033db43f34fc2b7ac84d68e25e986a5`. Blind verdicts SHA-256 is `5dffc9b435b2e4b4c7db82517e71e7e849b90ce2e006e750e09c248d490f26c9`. Rankings SHA-256 is `5d334438d30e0fb504d398b1dd925a30438b2fab2149a771b866fe493213516f`. Source and model hashes and local execution commands are recorded in the protocol and README. [Reproduction](README.md)

## Grammar-constrained generation

The independent constrained generator accounted for all 14,127 source IDs. It produced 11,453 usable questions, skipped 2,644, and returned 30 invalid forms. Of the 320 fresh confirmation properties, 256 generated valid questions. The blind audit found 34 faithful, four with semantic drift and two unclear among 40 generated questions. Drift included substituting grammatical gender for noun class, moving a descriptor's identifier onto the whole thesaurus, and dropping a defining condition from an enzyme relation.

| Condition | Frozen / executed | Lexical origin and native attestation | MiniLM origin and native attestation |
| --- | ---: | ---: | ---: |
| All generated requests | 320 / 256 | 55 / 134 / 150 | 252 / 256 / 256 |
| Source type supplied | 167 / 133 | 33 / 79 / 82 | 130 / 133 / 133 |
| No type supplied | 153 / 123 | 22 / 55 / 68 | 122 / 123 / 123 |
| No exact source heading copied | 65 / 65 | 3 / 7 / 9 | 62 / 65 / 65 |
| Blindly judged faithful | 34 / 34 | 9 / 23 / 25 | 34 / 34 / 34 |
| Literal controls, native attestation | 320 / 320 | 320 / 320 / 320 | 320 / 320 / 320 |
| Literal controls, origin only | 320 / 320 | 319 / 320 / 320 | 319 / 320 / 320 |

The confirmation properties contain 268 external identifiers, 26 entity-valued properties and 26 other datatypes. The 34 blindly judged faithful cases contain 29, two and three, respectively. In a descriptive breakdown of the 256 executed requests, native first-action success was 39 to 207 for 208 external identifiers, five to 22 for 24 entity properties, and 11 to 23 for 24 other datatypes. A stricter post hoc wording check ignored questions that copied a whole label, alias or description from the source. First-action success in the 43 remaining cases was three to 40. No whole-field copy does not imply independent wording or role equivalence. Across both arms 11,133 eligible native actions replayed and 10,551 remained unattested.

The two generation studies use disjoint confirmation families. Their valid-generation rates reveal a large format difference, but the method did not hold question wording constant between those cohorts. Both retrieval arms in each study used identical inputs and the complete same vocabulary. The semantic encoder can retrieve source-generated paraphrases that lexical search misses. These are model-generated property questions with source-origin correspondences. Even the blindly judged sample does not test grounding real conversation, executing a graph relation under scope, or answering the user. No fit or runtime activation followed this study.

The retained CPU index is shared across both conditions. With the existing cache, encoding 576 queries took 0.83 seconds and exact search took 0.50 seconds. The grammar-constrained JSONL SHA-256 is `88a16018f911c1f6f821eeb8f5b3d347715a012b4844da56a3d290073902ccfa`. Blind verdicts SHA-256 is `041414ae377d6a34adad7d8d4b4d5894de0a46ab55c2965297e8b78e85aa1b3b`. Rankings SHA-256 is `29a96dd5cc6af726eb11bf8792b3aa97ce289fb8827454a6d13b64241a8c280e`.
