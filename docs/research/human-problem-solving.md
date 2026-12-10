# Human problem-solving techniques and implementation decisions

The analysis below uses primary works to identify useful design techniques. Correspondences with this library are engineering choices. They do not claim that the architecture replicates the brain or that an operations catalog automatically acquires human understanding.

## 1. Differences, operators and subgoals

Newell and Simon treat symbolic problem solving through the generation and examination of candidate structures, using problem knowledge to guide the search. Means–ends analysis selects operators relative to relevant differences between the situation and the goal; this requires a representation of the domain and of the operators. The work emphasizes the need to verify the behavior of built systems, including combinatorial difficulties. The source is [Computer Science as Empirical Inquiry: Symbols and Search, 1976](https://www.contrib.andrew.cmu.edu/~kk3n/80-300/newell-simon1976.pdf), published in Communications of the ACM, 19(3), 113–126, [DOI](https://doi.org/10.1145/360018.360022).

In the library, the useful difference is a concrete obligation not yet supported. A rule can produce an intermediate lemma; a tool can compute a closure, eliminate an impossible value from a domain or find a counterexample. The choice of that step must be tied to an explicit frontier. Reducing the number of wires is not by itself progress: an intermediate result can introduce new facts and still reduce the necessary search.

We do not impose that every step must decrease a heuristic function. Sometimes exploring a branch, bypassing a local minimum or retracting a hypothesis is necessary. The controller keeps the frontier, the evidence and the budget; the verifier decides whether the goal is met.

## 2. Monitoring and metacognitive control

Nelson and Narens separate the object level from a level that models its state. Monitoring transmits information to the meta-level, and control changes the activity of the object level. The authors explicitly discuss that self-report does not automatically provide a truthful description of internal processes. The source is [Metamemory: A Theoretical Framework and New Findings, 1990](https://sites.socsci.uci.edu/~lnarens/1990/Nelson%26Narens_Book_Chapter_1990.pdf), The Psychology of Learning and Motivation, 26.

The implementation separates reading the evidence from modifying the request. `history.provenance`, `memory.trace-support` and `task.progress` monitor explicit records. `task.propose-revision`, `task.suspend` and `question.resolve` control the working state through versioned operations. A statement such as "I believe I have solved it" cannot replace the support of an obligation. The user's reaction can guide goal change, and the original and the proposal remain inspectable.

## 3. Structural analogy and hypotheses

Gentner defines analogy through correspondences between relational structures and distinguishes these correspondences from mere attribute similarity. The relations and their organization matter for the candidate inferences transferred between domains. The source is [Structure-Mapping: A Theoretical Framework for Analogy, 1983](https://groups.psych.northwestern.edu/gentner/papers/Gentner83.2b.pdf), Cognitive Science, 7, 155–170, [DOI](https://doi.org/10.1207/s15516709cog0702_3).

The consequence for SOP representation is that a relevant candidate must preserve roles and relations, not just common tokens. An analogous result is a proposal. It can indicate a tool, a subgoal, or a hypothesis to test; it does not certify the transfer of a property. Hypothesis branches and their comparison make this difference explicit. Vocabulary mappings used at execution time must be declared or verified independently of the similarity score.

## 4. Learning procedures from useful traces

Rosenbloom, Laird, and Newell describe chunking as the acquisition of productions that summarize subgoal results. Relevant conditions can be identified by tracing back the traces that contributed to the result; productions that only change preferences affect efficiency, not the justification of the result. The source is [The Chunking of Skill and Knowledge, 1987](https://iiif.library.cmu.edu/file/Newell_box00009_fld00565_doc0003/Newell_box00009_fld00565_doc0003.pdf), manuscript in the Carnegie Mellon archive. The previous article is [Chunking in Soar: The Anatomy of a General Learning Mechanism, 1986](https://mlanthology.org/mlj/1986/laird1986mlj-chunking/), [DOI](https://doi.org/10.1023/A:1022639103969).

In this architecture there are two distinct learning targets. The verified trace can provide examples for relevance and prioritization. Separately, a coding agent can extract a repeatable algorithm or procedure into a tool with a contract and tests. A learned heuristic that orders the search does not become a deduction rule. A new macroprocedure must preserve the conditions necessary for the result, not just a sequence that worked once. This revision does not implement the full automatic compilation of Soar productions.

## 5. Representations that change the cost of search

Larkin and Simon show that representations with the same information can have different access and inference costs. External organization can make necessary relations immediately accessible and can avoid recomputing them. The source is [Why a Diagram Is (Sometimes) Worth Ten Thousand Words, 1987](https://mechanism.ucsd.edu/bill/teaching/F12/cs200/Readings/larkin.whyadiagramissometimesworth.1987.pdf), Cognitive Science, 11, 65–99.

For the engine, the practical consequence is normalizing relations and keeping working structures suited to the algorithm: adjacency lists for graphs, domains for CSPs, indexes on roles for facts, and supports for conclusions. A tool that builds such a representation can contribute without yet producing the final answer. A neural score is useful after an efficient structural selection; evaluating all billions of facts at every turn is not justified by this analogy.

## 6. Fast processing and deliberate verification

Evans and Stanovich defend a distinction between autonomous processes that produce implicit responses and processes that support hypothetical reasoning with higher working-memory demand. They discuss a family of theories, not a single mandatory model. The source is [Dual-Process Theories of Higher Cognition: Advancing the Debate, 2013](https://journals.sagepub.com/doi/10.1177/1745691612460685), Perspectives on Psychological Science, 8(3), 223–241.

Here, the functional analogy is between the rapid proposal of candidates and their explicit verification. `intuition-relevance` can order facts, rules, or steps; symbolic reasoning verifies types, premises, constraints, and the result. Composing algorithmic tools can be fast without being neural. Therefore, "System 1" is not a sufficient technical definition for deciding what must be trained.

## 7. What the evaluation must measure

| Question | The required evidence |
|---|---|
| Does the intermediate step help? | Same problem and same budget, with and without that step; verified result, expansions, and time. |
| Did the selection find the useful premises? | Recall for verified supports and solvability after selection; not just a classification score. |
| Does metacognition reflect execution? | The report corresponds to obligations and accepted observations, including after invalidations. |
| Was a hypothesis confused with truth? | No hypothetical branch produces a confirmed fact without the prescribed verification. |
| Does a question help the user continue? | The alternatives are concrete and valid circuits; the choice produces the described difference. |
| Is learning generalization? | Separate problems/conversations between training and test, plus ablations and negative cases. |

These criteria are the project's engineering proposal. They allow evaluating the contribution of each mechanism without inferring general competence from the number of tools or from the name of a cognitive theory.
