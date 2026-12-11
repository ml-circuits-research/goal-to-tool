# SOP interchange

Use [interchange-catalog.sop](../../schemas/interchange-catalog.sop) for tool contracts and [interchange-knowledge.sop](../../schemas/interchange-knowledge.sop) for package manifests and native fact datasets. Both schemas are single-module SOP documents checked against the upstream core schema. The semantic-goal boundary uses the [upstream semantic-goal schema](../../schemas/semantic-goal.sop).

The interchange profiles retain exact legacy wire IDs and references. They map legacy type names into a single module, convert declared field keys to lowercase snake case, and represent domain-specific columns as referenced field wires. The local compiler remains responsible for datatype refinements, cross-wire ownership, tool bindings, rule safety and fact identity. CSV datasets use their declared mappings directly.

Use `encodeInterchangeSop(source, 'catalog' | 'knowledge')` to convert existing contracts or facts and `decodeInterchangeSop(source, profile)` before invoking a low-level API that takes a legacy circuit. The folder and ZIP package loaders, and the tool ZIP loader, accept the corresponding interchange files directly. Existing unconverted workspace snapshots, bindings, runtime traces, and tests still use their original profiles.

Run `npm run verify:nlu` to validate both schemas and check the eligible catalogs and knowledge circuits with the upstream validator. The verifier also compares each converted circuit with its decoded wire representation.

The generated profiles support the core `decimal` value kind. Numeric fields
also retain the core `atom` kind for exponent notation, which the local numeric
parser validates. Conversion preserves parsed numeric values and may
canonicalize their spelling. Validating the schema declarations themselves
requires a core schema that recognizes `decimal`. The separate pinned
semantic-goal schema has its own slot-specific numeric rules.
