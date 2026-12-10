# Repeat a verified operation with a new operand

Use `createContinuationGrounder({ catalog: session.registered.catalog, ground })` after local interpretation has left a turn unmatched. Call `stage.ground(goalSop, { syntax, text })` with one selected syntax circuit and its semantic-goal circuit. An accepted continuation includes the previous execution and operation IDs, the operand name and type, the agreed replacement, and the observed circuits. Submit its new request through the existing session.

After each completed turn, call `stage.observe({ plan, response })` once, using the actual plan and response. Call `stage.observe()` on any abstention, interruption or ambiguity, so a later elliptical turn cannot reuse an older operation. Pass a verified response only when the visible turn had a single unambiguous execution. The stage checks the successful receipt, recorded invocation and matching observation before retaining an antecedent. Write operations and incomplete receipts do not establish one.

The adapter supports a single clearly declared numeric scalar or list operand. It does not carry over a second operand or an optional input that the prior request supplied. It accepts a bounded family of repeat and replacement forms when the original text, selected syntax and semantic goal retain all numeric values in the same order. The typed clarification parser reads the explicit replacement, then the symbolic grounder revalidates the new complete request.

The [captured browser-reader cases](observed.sop) include 9 valid replacements and 11 abstentions. Bare ellipses with no semantic goal, missing values, negation, qualifiers, and readings that lost a sign or decimal do not execute. The regression suite also repeats an archive lookup with its declared scalar turn number. Run `node skills/continuation/observe.mjs` to compare the packaged brainVSS reader in the adjacent nlu-demo checkout against the captured evidence. This command writes its observed SOP to stdout.

## Ask which operation to use

Call `beginTurn()` exactly once at the start of each user turn. When an explicit numeric replacement has no verified antecedent, the stage returns `needs_input` with a question asking which operation to use. Call `retainPending(result)` only for the selected result that the host presents to the user. This keeps speculative reader alternatives from storing values.

On the next turn, ground the newly named operation independently and submit its request normally. If that produces a typed question, call `takePending({ plan, response })`. A successful handoff supplies a semantic answer and its question ID for the regular reply path. It applies only to the named read-only operation with a single missing required operand and no other supplied inputs. The handoff consumes the saved values. An incompatible result or a further turn also discards them.
