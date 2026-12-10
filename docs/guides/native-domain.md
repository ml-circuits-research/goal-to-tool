# Nominal facts, contracts, and tool adaptation in v4

**Semantic-goal is the request language, not the universal schema for all data.** In v4 a domain defines fields with its own names. The representation remains SOP. The upstream schema is not changed and no public JSON format is introduced. Old semantic-goal facts continue to work.

## 1. The domain's common vocabulary

Example from the [ledger catalog](../../examples/real-sqlite/catalog.sop):

```sop
@account fact.spec concept="account" mode="state"
@account_id fact.slot fact=$account role="accountId" datatype="string" required=true
@account_balance fact.slot fact=$account role="balance" datatype="integer" required=true
@account_version fact.slot fact=$account role="version" datatype="integer" required=true
@account_key fact.key fact=$account role="accountId" order=1
```

The operational fact:

```sop
@a kb.fact concept="account" accountId="account-1" balance=100 version=1
```

Identity is `accountId`, not the combination of all properties. A new observation about the same identity replaces the state. `fact.slot` nominally declares the allowed fields, types, and requiredness. Different sources must be normalized to the same domain contract before integration; a similar name does not prove semantic equivalence. Import can be done with `store.importSop` or batches of native values via an adapter. Do not load the entire corpus into `domainContextText`.

A mapping between the NLU interface and the domain is explicit:

```sop
@balance_map query.role concept="account" semantic="quantity" field="balance"
@account_map query.role concept="account" semantic="theme" field="accountId"
@balance_binding query.binding concept="account" role="balance"
```

`query.role` maps input and projection roles to nominal fields. `query.binding` establishes the extracted value when the contract requires it. There are no automatic conversions between unknown concepts. `goal.intent` and `goal.want` interpret goals, for example:

```sop
@post_intent goal.intent concept="post-credit"
@post_goal kb.pattern concept="credit" transactionId=?theme accountId=?recipient amount=?quantity status="posted"
@post_want goal.want intent=$post_intent order=1 pattern=$post_goal
```

## 2. The tool and the actual result

A tool declares the parameter schema (`tool.param`), what must be true (`tool.need`), what it can produce (`tool.provide`), the unknown outputs before execution (`tool.output`), and all observable results (`tool.outcome`, `tool.observe`, `tool.invalidate`). For global planning, add `tool.transition` and `tool.effect` when the success effects are known. Do not infer from the name of a command that it is pure, idempotent, or atomic.

The real example has a tool `account.inspect` that produces the account version and a `credit.post` that requests that version. The full contract also declares the `conflict` result, which provides the version and the current balance. For details of all fields consult the [general guide](tool-authoring.md). The adapter responds with a separate SOP protocol:

```sop
@observation kb.observation operation="op1" tool="account.inspect" outcome="ok"
@fact_1 kb.fact concept="account" accountId="account-1" balance=100 version=1
```

`kb.evidence` and `kb.page` have their own protocol fields, including `observedAt`, `source`, `snapshot`, `cursor`, `nextCursor`, `complete`. Complex values continue to use existing literal-carriers, without interpreting those values as tasks. Structural validation is followed by verification of the outcome contract. The separate native input is `domainContextText`; `contextText` remains semantic-goal. The checkpoint includes the exact identity of both contexts.

## 3. Contract shorthand, without hidden assumptions

`author.tool` is a minimal SOP authoring syntax for **pure/read** tools with a single success response `ok`. The fields are `name`, `handler`, `kind`, `cost`, zero or more `needs=$pattern`, one or more `provides=$pattern`. Parameters and outputs are declared normally via `tool.param` and `tool.output`, referencing the tool ID. Example replacing the `inspect` declaration in the catalog (if the adapter guarantees that the resource exists):

```sop
@inspect author.tool name="account.inspect" handler="ledger.inspect" kind="read" cost=1 provides=$inspect_result
```

The compiler emits `tool.spec` with `retries=0`, `idempotent=true`, the conditions `tool.need`, `tool.provide`, a `tool.outcome` `ok/continue/none`, and one `tool.observe required=true` for each promised result. It does not invent parameters, mappings, effects, or error handling. All expanded declarations pass through `loadCatalog`. If the adapter can respond `missing`, as in the real ledger example, keep the explicit contract for that case. Writes are not permitted through this shorthand. Tests also verify and reject missing references.

```sh
node scripts/compile-catalog.mjs author.sop catalog.sop
```

This is not yet a complete OpenAPI/TypeScript compiler. Importing a signature can automate types and parameters, not truth conditions or effect semantics. An LLM can propose the catalog; static verification and adapter tests remain mandatory.

## 4. Example without an effect simulator

```sh
node scripts/real-ledger-demo.mjs
```

The adapter works with a local SQLite database, synthetic data, and real SQL transactions. It starts from balance 100. An external update increments the version after inspection, before the first posting. The agent detects the conflict, changes the argument version, and replans. Posting +7 is confirmed, and reopening the database and repeating the same `transactionId` does not double the effect. The result is balance 107, a single transaction. No external financial accounts or services are accessed. [SOP trail ](../../runs/review-v4/real-ledger/verification.sop) and [evidence ](../../runs/review-v4/real-ledger/progress.sop) are generated by the script.
