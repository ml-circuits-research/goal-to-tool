# Optional semantic reference recovery

`createSemanticReferenceRecovery(referenceGrammar)` inspects the original
semantic-goal circuit alongside its original text and available syntax. It uses
the supplied English reference grammar to identify a witnessed participant
role. A unique contextual mention can produce a proposed circuit with the
original circuit, mention and role kept as evidence. Competing candidates,
conflicting names and absent witnesses produce no proposed circuit.

The recovery supports a named owner or a typed singleton owner. It preserves
other constraints and leaves an owner with extra qualifiers unresolved.
The calling skill checks the requested field and scope independently. A
proposal does not verify an entity or an answer against a source.

Strict mode bypasses the module. Ordinary Node chat uses the module only
through the explicit experimental `attestedSourceGoals` option. The planner
selects eligible contextual mentions from its scoped facts and verifies the
requested property separately.

Callers supply only mentions eligible for the current source scope and
dialogue window. An explicitly incompatible mention kind is rejected. This
module does not establish a mention's type or recency by itself.
