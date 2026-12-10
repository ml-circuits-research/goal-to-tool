# Catalogul celor 100 de tooluri

Acest index este generat din descrierile executate. Contractele, bindingurile și cunoașterea sunt în [catalog/default](../../catalog/default). Schemele fiecărui argument sunt în tools.sop; sensul algoritmilor și limitele sunt în ghidurile familiei.

| Familie | Tooluri |
|---|---:|
| deduction | 5 |
| verification | 3 |
| propositional | 6 |
| abduction | 5 |
| induction | 5 |
| graph | 9 |
| constraint | 4 |
| heuristic | 2 |
| exact-math | 5 |
| calculation | 3 |
| collections | 1 |
| relations | 2 |
| intervals | 3 |
| combinatorics | 1 |
| probability | 2 |
| decision | 4 |
| conversation-history | 10 |
| conversation-memory | 10 |
| conversation-task | 8 |
| conversation-question | 2 |
| metareasoning | 5 |
| retrieval | 2 |
| search | 1 |
| learning | 1 |
| communication | 1 |

## deduction

| Tool | Operație | Premise produse de alte tooluri |
|---|---|---|
| `logic.horn.normalize` | Normalize finite ground Horn facts and rules, retaining explicit negative literals. | Argumente și context declarat |
| `logic.horn.forward` | Compute the least Horn closure with explicit derivation support. | `logic.horn.normalize` |
| `logic.horn.explain` | Extract only the derivation ancestors supporting the requested Horn conclusion. | `logic.horn.forward` |
| `logic.horn.consistency` | Find explicit positive/negative contradictions in a completed Horn closure. | `logic.horn.forward` |
| `logic.horn.backchain` | Regress a query through ground Horn rules and report a proof or missing leaves. | `logic.horn.normalize` |

## verification

| Tool | Operație | Premise produse de alte tooluri |
|---|---|---|
| `logic.horn.verify-proof` | Verify an ordered proof against exact input facts and rule IDs. | Argumente și context declarat |
| `graph.path.verify` | Verify each edge of a supplied path and compute its least parallel-edge cost. | `graph.normalize` |
| `csp.verify` | Check a supplied complete assignment against original domains and constraints. | Argumente și context declarat |

## propositional

| Tool | Operație | Premise produse de alte tooluri |
|---|---|---|
| `logic.proposition.evaluate` | Evaluate a finite Boolean formula under a total assignment. | Argumente și context declarat |
| `logic.proposition.satisfy` | Find a model of a finite Boolean formula or exhaust its assignments. | Argumente și context declarat |
| `logic.proposition.entails` | Test finite propositional entailment by searching for a countermodel. | Argumente și context declarat |
| `logic.proposition.equivalent` | Compare two formulas over all their shared finite assignments. | Argumente și context declarat |
| `logic.proposition.counterexample` | Find an assignment falsifying a proposed universal Boolean claim. | Argumente și context declarat |
| `logic.cnf.unit-propagate` | Propagate unit clauses and detect conflicts without claiming general SAT completeness. | Argumente și context declarat |

## abduction

| Tool | Operație | Premise produse de alte tooluri |
|---|---|---|
| `logic.abduction.enumerate` | Enumerate consistent abducible subsets whose Horn closure explains all observations. | Argumente și context declarat |
| `logic.abduction.minimal` | Keep subset-minimal explanations after complete finite enumeration. | `logic.abduction.enumerate` |
| `logic.abduction.discriminate` | Find unobserved consequences that distinguish minimal hypotheses. | `logic.abduction.minimal` |
| `logic.abduction.check` | Verify one proposed explanation for consistency and sufficiency. | Argumente și context declarat |
| `logic.abduction.rank` | Rank minimal hypotheses by explicitly supplied additive assumption costs. | `logic.abduction.minimal` |

## induction

| Tool | Operație | Premise produse de alte tooluri |
|---|---|---|
| `induction.conjunction.learn` | Learn the most specific equality conjunction shared by all positive examples. | Argumente și context declarat |
| `induction.conjunction.predict` | Apply a verified training-fit conjunction to a new feature record. | `induction.conjunction.learn` |
| `induction.sequence.fit` | Fit bounded arithmetic, geometric and quadratic sequence hypotheses. | Argumente și context declarat |
| `induction.table.counterexamples` | Find labeled examples that contradict an explicit equality-conjunction hypothesis. | Argumente și context declarat |
| `induction.rule.score` | Measure precision, recall and confusion counts for an explicit learned conjunction. | Argumente și context declarat |

## graph

| Tool | Operație | Premise produse de alte tooluri |
|---|---|---|
| `graph.normalize` | Validate explicit graph identities, endpoints, direction and finite edge weights. | Argumente și context declarat |
| `graph.reachable` | Compute reachable vertices with bounded breadth-first exploration. | `graph.normalize` |
| `graph.shortest-path` | Find a minimum-weight path using bounded Dijkstra exploration. | `graph.normalize` |
| `graph.topological` | Produce a topological order or a residual blocked by directed cycles. | `graph.normalize` |
| `graph.strong-components` | Partition a directed graph into strongly connected components. | `graph.normalize` |
| `graph.articulation` | Find articulation vertices of a finite undirected graph. | `graph.normalize` |
| `graph.minimum-spanning` | Construct a minimum spanning forest by Kruskal edge selection. | `graph.normalize` |
| `graph.bipartite` | Check two-colorability and return a conflict edge when it fails. | `graph.normalize` |
| `graph.critical-path` | Compute earliest starts and makespan for precedence-constrained node durations. | `graph.normalize` |

## constraint

| Tool | Operație | Premise produse de alte tooluri |
|---|---|---|
| `csp.normalize` | Validate finite domains and explicit binary constraints. | Argumente și context declarat |
| `csp.ac3` | Enforce arc consistency and retain reasons for removed domain values. | `csp.normalize` |
| `csp.solve` | Find a finite-CSP solution with MRV ordering and bounded backtracking. | `csp.ac3` |
| `csp.all-different` | Prune all-different domains by testing perfect-matching support for each value. | Argumente și context declarat |

## heuristic

| Tool | Operație | Premise produse de alte tooluri |
|---|---|---|
| `csp.mrv` | Choose an unresolved variable by minimum remaining values, breaking ties by degree. | Argumente și context declarat |
| `decision.set-cover` | Construct a greedy weighted cover of explicitly listed requirements. | Argumente și context declarat |

## exact-math

| Tool | Operație | Premise produse de alte tooluri |
|---|---|---|
| `math.rational.evaluate` | Evaluate an explicit arithmetic expression using bounded exact rational arithmetic. | Argumente și context declarat |
| `math.integer.gcd` | Compute a greatest common divisor and a Bezout certificate. | Argumente și context declarat |
| `math.integer.mod-inverse` | Find a modular multiplicative inverse with an exact gcd witness. | Argumente și context declarat |
| `math.integer.chinese-remainder` | Solve compatible modular congruences, including non-coprime moduli. | Argumente și context declarat |
| `math.linear.solve` | Solve a finite rational linear system by exact Gauss-Jordan elimination. | Argumente și context declarat |

## calculation

| Tool | Operație | Premise produse de alte tooluri |
|---|---|---|
| `math.polynomial.evaluate` | Evaluate a polynomial and its derivative by Horner recurrences. | Argumente și context declarat |
| `math.statistics.describe` | Compute descriptive statistics with online variance accumulation. | Argumente și context declarat |
| `math.unit.convert` | Convert affine units only when their explicitly declared dimensions agree. | Argumente și context declarat |

## collections

| Tool | Operație | Premise produse de alte tooluri |
|---|---|---|
| `set.operations` | Compute finite set algebra and exact inclusion relations over string identities. | Argumente și context declarat |

## relations

| Tool | Operație | Premise produse de alte tooluri |
|---|---|---|
| `relation.transitive-closure` | Compute positive-length reachability closure of a finite declared relation. | Argumente și context declarat |
| `relation.equivalence-classes` | Build the least equivalence classes generated by explicit equality pairs. | Argumente și context declarat |

## intervals

| Tool | Operație | Premise produse de alte tooluri |
|---|---|---|
| `interval.normalize` | Normalize half-open intervals into a sorted disjoint union. | Argumente și context declarat |
| `interval.intersection` | Intersect two finite unions of half-open intervals. | Argumente și context declarat |
| `interval.earliest-fit` | Find the earliest continuous interval of a requested length after an optional lower bound. | `interval.normalize` |

## combinatorics

| Tool | Operație | Premise produse de alte tooluri |
|---|---|---|
| `combinatorics.matching` | Find a maximum bipartite matching using augmenting paths. | Argumente și context declarat |

## probability

| Tool | Operație | Premise produse de alte tooluri |
|---|---|---|
| `probability.bayes` | Condition an explicit finite prior on an explicitly supplied observation likelihood. | Argumente și context declarat |
| `probability.entropy` | Compute Shannon entropy of an explicit normalized finite distribution. | Argumente și context declarat |

## decision

| Tool | Operație | Premise produse de alte tooluri |
|---|---|---|
| `decision.expected-utility` | Rank actions by expected utility after an explicit Bayesian update. | `probability.bayes` |
| `decision.pareto` | Find nondominated alternatives under explicitly directed numerical criteria. | Argumente și context declarat |
| `decision.minimax` | Choose a maximin action against a finite set of adversarial outcomes. | Argumente și context declarat |
| `decision.information-gain` | Rank finite diagnostic questions by expected entropy reduction under declared likelihoods. | Argumente și context declarat |

## conversation-history

| Tool | Operație | Premise produse de alte tooluri |
|---|---|---|
| `history.list-turns` | List archived turn identity, task concept and execution status. | Argumente și context declarat |
| `history.find-turns` | Find turns containing a literal text fragment or an exact task concept. | Argumente și context declarat |
| `history.get-request` | Retrieve the immutable original and effective circuit of one archived turn. | Argumente și context declarat |
| `history.get-observations` | Retrieve tool observations, excluding rejected responses unless explicitly requested. | Argumente și context declarat |
| `history.get-questions` | Retrieve the clarification questions actually asked in one turn. | Argumente și context declarat |
| `history.get-answers` | Retrieve the answers actually supplied in one archived turn. | Argumente și context declarat |
| `history.get-task-status` | Report archived execution status from a retrieved request work product. | `history.get-request` |
| `history.compare-requests` | Compare wire records and exact text of two archived effective requests. | Argumente și context declarat |
| `history.provenance` | Locate an operation in the archive and report acceptance and source turn. | Argumente și context declarat |
| `history.summarize` | Produce a deterministic status summary from the retrieved turn list. | `history.list-turns` |

## conversation-memory

| Tool | Operație | Premise produse de alte tooluri |
|---|---|---|
| `memory.list-facts` | List active confirmed main-branch facts; hypotheses require explicit branch selection. | Argumente și context declarat |
| `memory.find-facts` | Find facts by exact concept, canonical identity or literal value fragment. | Argumente și context declarat |
| `memory.inspect-fact` | Inspect a fact, including source, epistemic status, revision and explicit support IDs. | Argumente și context declarat |
| `memory.find-conflicts` | Find unequal active assertions about the same concept and identity in a branch. | Argumente și context declarat |
| `memory.trace-support` | Traverse explicit support links and report missing or inactive premises. | `memory.inspect-fact` |
| `memory.propose-change` | Record a proposed new assertion or correction without applying it. | Argumente și context declarat |
| `memory.apply-change` | Apply a current proposal and invalidate dependent derived facts. | Argumente și context declarat |
| `memory.retract-fact` | Retract an accepted fact and transitively invalidate dependent conclusions. | Argumente și context declarat |
| `memory.assume` | Record a hypothetical fact in a named branch without promoting it to confirmed context. | Argumente și context declarat |
| `memory.compare-branches` | Compare the canonical identities and values of two hypothesis branches. | Argumente și context declarat |

## conversation-task

| Tool | Operație | Premise produse de alte tooluri |
|---|---|---|
| `task.list` | List workspace tasks with revision, parent and lifecycle state. | Argumente și context declarat |
| `task.inspect` | Inspect the current task circuit and its explicit obligation ledger. | Argumente și context declarat |
| `task.add` | Create a task in the workspace without executing its circuit. | Argumente și context declarat |
| `task.propose-revision` | Propose a new semantic-goal circuit while preserving protected restrictions. | Argumente și context declarat |
| `task.apply-revision` | Apply an unstale task revision, retaining history and resetting its support ledger. | Argumente și context declarat |
| `task.suspend` | Suspend a current workspace task without cancelling external operations. | Argumente și context declarat |
| `task.resume` | Reactivate a suspended workspace task without replaying an archived invocation. | Argumente și context declarat |
| `task.progress` | Compare expected obligations with the explicitly recorded support ledger. | `task.inspect` |

## conversation-question

| Tool | Operație | Premise produse de alte tooluri |
|---|---|---|
| `question.list` | List open or resolved questions and their typed choices. | Argumente și context declarat |
| `question.resolve` | Record a typed answer to one current question without inferring new facts from it. | Argumente și context declarat |

## metareasoning

| Tool | Operație | Premise produse de alte tooluri |
|---|---|---|
| `guidance.goal-gap` | Compare requested patterns with supplied evidence and retain exact witness indices. | Argumente și context declarat |
| `guidance.rank-obligations` | Order subgoals by an explicit expected gain/cost heuristic with blockers and risk. | Argumente și context declarat |
| `guidance.information-gain` | Calculate entropy reduction of complete disjoint answer partitions of weighted hypotheses. | Argumente și context declarat |
| `guidance.progress-assess` | Compare explicit progress counters without equating a heuristic improvement with task completion. | Argumente și context declarat |
| `guidance.choose-strategy` | Select an applicable declared strategy under a cost budget; report the heuristic used. | Argumente și context declarat |

## retrieval

| Tool | Operație | Premise produse de alte tooluri |
|---|---|---|
| `guidance.backward-relevance` | Compute a bounded backward Horn dependency slice; select candidate premises, not proved consequences. | Argumente și context declarat |
| `intuition-relevance` | Rerank a bounded candidate pool with the trained CPU neural model; return suggestions for formal checking. | Argumente și context declarat |

## search

| Tool | Operație | Premise produse de alte tooluri |
|---|---|---|
| `guidance.frontier-step` | Perform a bounded best-first search slice and retain its frontier. Independently validate any returned path. | Argumente și context declarat |

## learning

| Tool | Operație | Premise produse de alte tooluri |
|---|---|---|
| `intuition.feedback-record` | Record an explicitly verified or unknown feedback event for offline training preparation. | Argumente și context declarat |

## communication

| Tool | Operație | Premise produse de alte tooluri |
|---|---|---|
| `answer.progress-cnl` | Render a search observation as an English answer or an explicit intermediate contribution. | `guidance.frontier-step` (acceptă progres parțial) |

