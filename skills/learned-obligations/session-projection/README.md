# Request-scoped ThinkingSession projection

A host can supply `requestProjection` when it calls
`createThinkingSession` or `createDialogue`. The config contains a pinned
strategy ID, a synchronous `recognizes(original)` predicate and a synchronous
`project(semanticMeaning, {namespace, scope})` callback. Only an original
recognized query or task without an existing native entry point is eligible.
The callback may decline, report exact pending roles, or return a bare
effective task, an append-only catalog extension and the authorized source and
revision. The host selects the scope for a new turn and reauthorizes the saved
scope when rebuilding a previously projected turn. The namespace is stable for
that session and turn.

The validator permits new goal and dataflow-rule records only. The wanted effect
must come from an existing read or pure contract. Rule heads must correspond
to existing derived inputs and stay outside the prerequisite closure of
authorization predicates. The registered invoker recompiles its existing
bindings for the augmented catalog, with the original registries and
availability. The executive still verifies observations and enforces the
ordinary caller limits. A projection adds no source facts to session memory.

The session preserves the original circuit and existing linked operational
controls. It binds narrower host execution caps to the journalled request.
A linked execution metadata attachment retains exact fractional values in the
journalled request identity. The existing host limits enforce the caps. Unmapped
query-scoped preferences or unaccounted semantic roles leave the original goal
pending. A projected interface without a safe native clarification binding
does not invoke an interpretation fallback.

Export retains the original and effective circuits, the pinned configuration
identity, approved scope and caps. Restore regenerates any required overlay
from the configured callback. Resume also checks the current execution against
the existing journal fingerprint. The journal keeps projected rule execution
separate from new turns. These records preserve compatibility and validation
boundaries. They do not authenticate an untrusted general-purpose snapshot.

The fixture installs its static scalar query binding in the base catalog.
The existing native evidence presenter renders the observed count. The normal
Node chat host does not yet opt into this API. The [protocol](PROTOCOL.md)
covers ordinary ThinkingSession execution through the stand-alone fixture
entry point with inherited providers and source controls.
