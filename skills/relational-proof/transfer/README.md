# Two-hop requests across catalog worlds

The development panel contains 240 unrelated starting records from 28 SOP worlds. The confirmation panel contains 240 records from 23 worlds and excludes every starting entity used in development. Each has 180 single-turn requests and 60 two-turn requests. Both exclude the earlier v1 and v2 frozen chains. The source catalog and its typed targets determine the expected terminal values and assertion locations. Sampling balances worlds and assigns the four question forms independently of the answers. Some schema names produce awkward English. This benchmark measures access to known typed facts under controlled variation.

Every run submits the visible questions through the Node chat with automatic reader selection. Each case has a fresh session and hears its own replies. The scorer checks the visible terminal value with word boundaries and the two source assertions across the dialogue. It accepts any sequence of tool calls. The fixed-value metric suits these short factual results. It does not judge open-ended dialogue.

| Question form | Development before → after (of 60) | Disjoint confirmation before → after (of 60) |
| --- | ---: | ---: |
| Property of a related record | 36 → 36 | 39 → 39 |
| Named possessive | 41 → 41 | 36 → 36 |
| Property that a related subject has | 0 → 29 | 0 → 26 |
| Follow-up with a possessive pronoun | 30 → 30 | 43 → 43 |
| **Total value with both sources** | **107 → 136 of 240** | **118 → 144 of 240** |

The confirmed change projects the queried property and its nested owner from one complete circuit or two corroborated readings. It preserves the intermediate record type, role order and original syntax. Native planning binds the first observation to the second read. No previously correct case lost its terminal value or citations, and no technical errors occurred in these panels. The catalog knowledge and terminal values were available in both arms. The improvement on the 60 confirmation questions applies specifically to a different wording of the property-possession family. Further work needs a broader mix of goals, heterogeneous tools and missing or conflicting facts.

## Reproduction

From the toolkit root, point the Node runner at a demo checkout containing the split-circuit host seam. The baseline used packaged assets from demo `b5f5ec3`. The candidate used toolkit `10392d7` with the updated workspace host. Use an unused output filename for each run.

```sh
node skills/relational-proof/freeze.mjs --transfer-panels > /tmp/relation-panels.json
node skills/relational-proof/transfer/run.mjs /tmp/relation-panels.json confirmation ../nlu-demo . /tmp/relation-replies.json
node skills/relational-proof/transfer/score.mjs /tmp/relation-panels.json confirmation /tmp/relation-replies.json /tmp/relation-scores.json
```

Pass `development` to select the first panel. Replace the toolkit argument `.` with `packaged` to exercise the demo's installed toolkit.
