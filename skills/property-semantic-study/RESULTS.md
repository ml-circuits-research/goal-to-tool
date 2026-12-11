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

All 53,228 lexical fields were represented by 53,228 vectors, with no extra long-field chunks required. The 79 MiB exact CPU index took 71.6 seconds on four threads to create. After opening the cache, encoding the 337 queries took 0.42 seconds and exact search took 0.29 seconds. These are batch CPU measurements. The free-generation study is too small and too concentrated in copied headings to justify a production change or ranker fit. The separately frozen grammar-controlled follow-up is in progress.

The free-generation JSONL SHA-256 is `d301934c107926ff111244ec27ed1862f033db43f34fc2b7ac84d68e25e986a5`. Blind verdicts SHA-256 is `5dffc9b435b2e4b4c7db82517e71e7e849b90ce2e006e750e09c248d490f26c9`. Rankings SHA-256 is `5d334438d30e0fb504d398b1dd925a30438b2fab2149a771b866fe493213516f`. Source and model hashes and local execution commands are recorded in the protocol and README. [Reproduction](README.md)
