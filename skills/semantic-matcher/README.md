# Checked semantic circuit matching

Use `compileSemanticMatcher` with SOP pattern declarations and pass the
result of `checkSemanticGoal` to the matcher. The matcher does not read
English text or choose a tool. The vocabulary that installs a pattern
also decides how its typed captures can become a native goal.

- A `pattern` identifies a root `node`. A `node` names the semantic wire
  kind and owns one `role` declaration per matched key.
- A `role` specifies an explicit sequence or bag of `term` references.
  A sequence preserves slot order. A bag allows permutation but every
  occurrence must match exactly once. A sequence can instead capture a
  typed scalar list with explicit minimum and maximum cardinality.
- A `term` matches a typed scalar literal, captures a typed scalar,
  follows a declared node reference, or selects one of several declared
  terms. A repeated capture must unify with its earlier value and kind.
  References to one pattern node must always name the same source wire.
  Distinct pattern nodes require distinct source wires.
- A match includes a slot and node witness for the entire checked circuit.
  Extra qualifiers, unseen wires and incomplete captures produce no
  match. Ambiguity and search-budget exhaustion are separate outcomes.

The comparison profile uses the same grammar under its own
`comparison` namespace and validates it with its ordinary source schema.
The runner limits the size of the declaration and checked input and
bounds backtracking. It preserves raw semantic readings unchanged.
