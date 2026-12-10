# Skill for coding agent: SOP Knowledge Authoring

The delivered skill is in [skills/sop-add-knowledge/SKILL.md](../../skills/sop-add-knowledge/SKILL.md). It is a procedure for the agent that prepares and verifies the project; it does not enter the symbolic execution loop. Its instructions are in English for reuse by coding agents, while the project guides are in Romanian.

## What task you give it

An example of a complete request:

> Use the SOP Knowledge Authoring skill from `skills/sop-add-knowledge/SKILL.md`. Add the CSV inventory export from the indicated directory, preserving the source and the observation time. Reuse existing concepts and explain the mapping of each column. Prepare a package, import into a temporary database, and demonstrate the required semantic-goal request, including a case without sufficient premises. Do not modify the production database in this task.

If the import into the target database is already authorized, state the database path and the scope of the change. The skill requires preview and verification of content/snapshot, without turning these verifications into a repeated approval of the same action.

## What it must produce

| Result | Why it is necessary |
|---|---|
| Source contract: identities, fields, units, time, provenance | Prevents arbitrary equivalence of similar labels. |
| Manifest, mappings, and canonical data | Allows repeating the import with the same semantics. |
| Additional rules or contracts, only if missing | Makes explicit the link from data to the conditions of a tool or goal. |
| Reports `validate`, `preview`, `import`, `check` | Show what was verified and what changes were applied. |
| Semantic-goal request, plans, observations, and tests | Show the effective use of knowledge and correct stopping when a premise is missing. |
| Documenting the change in `docs/knowledge/` | Allows another agent or engineer to review the intent and continue. |

The skill does not require a new tool for each question. First it checks whether the new data fits the existing catalog. Add a rule or a contract only when the required relationship is missing. For a capability outside the logical fragment, request an explicit algorithm implementation or an engine extension; do not hide that capability in descriptive text.

## How to reuse it

You can point directly to the file of a coding agent that can read local instructions. If your environment has a skill installation mechanism, copy the entire `sop-add-knowledge` directory, including `references/` and `agents/`, according to that mechanism. The skill name is `sop-add-knowledge`. Do not assume that the mere existence of a directory in `docs/` automatically installs it in any agent.

The skill first verifies that it is working with a version that includes `scripts/knowledge.mjs` and `src/knowledge-package.mjs`. v5 commands must not be applied to a v4 copy without this check. Detailed documentation is in [procedure](workflow.md), [package schema](package-schema.md) and [sources](sources.md).

## Functions and commands existing in v6

The skill now includes the [source-to-contract-to-binding procedure](../../skills/sop-add-knowledge/references/tool-bindings.md). For such a task, you can request:

> Use sop-add-knowledge on this project. Read the indicated module and API documentation. Integrate the functions through SOP contracts and bindings, without branches in the engine by tool name. Declare the premises, units, result identities and all relevant outcomes. Demonstrate a semantic-goal request that composes at least two functions, a new input and negative cases. For dialogue, add CNL labels, argument sources and justified equivalences. Keep all guides in docs/ and the traces in SOP.

The author separately produces the `tool.*` semantics, the `binding.*` interface binding and the acceptance requests. The `agent.call` circuits are produced by the executive. Ordinary functions may return native values; the binder transforms them into validated observations. For a protocol outside the generic fragment, the skill requires a registered adapter and tests its boundary, without claiming that the schema alone executes that protocol.

[Availability integration](availability/README.md) is the result of applying the skill in a separate context, starting from three functions and their documentation. The agent authored the contracts, bindings, import and nine scenarios; the core was not modified. The example demonstrates the procedure on a new domain, with independently verified results. [Conversation history](../dialogue/history-tools.md) shows how the transcript can also be exposed through declared tools, preserving the distinction between historical evidence and current state.
