# Research and external sources for relevance

## What is actually used

The v1 training data is generated locally; no external corpus has been downloaded or imported to obtain the shipped figures. [sources.sop](../../data/intuition/sources.sop) records the local origin, the transformation and the corpus hash. The references below ground the architecture and propose sources for later iterations.

**Premise selection.** [DeepMath — Deep Sequence Models for Premise Selection](https://arxiv.org/abs/1606.04442) studies neural premise selection for automated theorem proving on the Mizar corpus, in a two-stage approach. The useful link here is the separation of selection from proving. Our model is much smaller and receives explicit structural features; it does not reproduce the model or the results of the article.

**Dependency extraction from proofs.** [LeanDojo](https://arxiv.org/abs/2306.15626) and [the authors' implementation](https://github.com/lean-dojo/LeanDojo) provide infrastructure for interacting with Lean and premise retrieval. [The v5 release of the benchmark](https://zenodo.org/records/10114157) identifies a concrete artifact and declares CC BY 2.0 for the data. The code license and the licenses of the Lean projects from which proofs are extracted are distinct matters; an import must preserve the attribution and the exact version.

**Contrastive pretraining.** [Unsupervised Dense Information Retrieval with Contrastive Learning](https://arxiv.org/abs/2112.09118) and [Contriever](https://github.com/facebookresearch/contriever) describe learning retrieval representations from contrastive positive and negative views. This inspires the two-encoder proposal, not a component implemented in v1. The learned semantic neighborhood does not constitute a logical proof.

**Retrieval evaluation across different distributions.** [BEIR](https://github.com/beir-cellar/beir) gathers information retrieval benchmarks and enables comparisons between lexical, dense systems and rerankers. The repository declares Apache 2.0 for the code; the component corpora have their own terms. Document relevance labels can train retrieval, but they do not certify the support of an SOP proof.

**Vector indexing.** [Faiss](https://faiss.ai/) and [index documentation](https://github.com/facebookresearch/faiss/wiki/Faiss-indexes) describe exact and approximate alternatives, including compression. This is a backend candidate for the global corpus; the v7 distribution does not include Faiss and has not been benchmarked on billions of facts.

## Import plan, with semantics preserved

| Source | What can become a candidate | Available label | Required adaptor |
|---|---|---|---|
| Local Horn/graph generators | Fact, conjunctive rule, edge, bound | Support reverified by the shipped solver | Implemented in `dataset.mjs`. |
| LeanDojo / Lean project | Theorem, lemma, proof state, accessible premise | Dependencies from a rerun proof | AST, identity bindings, and external Lean verifier; not textual conversion to Horn. |
| Mizar corpus for premises | Conjecture and candidate formulas | Premises of a verified proof | Formalism parser, library version, compatible verifier. |
| A BEIR component | Document/passage and query | Source relevance judgment | Document schema, provenance, textual encoder; retrieval evaluation separate from proof coverage. |
| Application runs | Facts used, rules applied, observations from tools | Support confirmed by the application verifier | Shipped collector plus stable identities and domain-specific verifier. |

For each source, define a mapping table before import: external field → SOP concept/role, identity, type, unit, polarity, quantification domain, and interpretation version. For example, a Horn ground rule `p(a) ∧ q(a) → r(a)` can be represented by a candidate `rule` whose body consists of two atom identities and a head. A dependent Lean proof cannot be reduced to the same representation without losing semantics: keep the AST and delegate verification to Lean.

The same fact from two sources receives the same canonical identity only if the equivalence rules justify it. Otherwise keep two statements and the explicit link of equivalence or incompatibility. A similar name or a close embedding does not produce this equivalence. Provenance and usage rights live in the import manifest, at the source level, not repeated as a URL on each role.

The schema `intuition.source` allows a minimal SOP manifest. This is an example of a plan, not evidence of an executed import:

```sop
@lean_release intuition.source name="leandojo-benchmark" version="v5" origin="https://zenodo.org/records/10114157" license="CC-BY-2.0" artifact="external/leandojo-v5" checksum="to-be-computed-after-download" transform="planned:lean-ast-adapter-v1" verification="planned:Lean-replay" status="proposed-not-imported"
```

At import time, replace the hash and state with computed values and keep the manifest next to the converted artifact. Verify in the primary source the exact release license, attribution, and rights of the included corpora. Do not infer the data license from the code license. Keep the original sources needed for audit, but give the engine the canonical circuit and its indexes.

## Building the ranking examples

The positive example must be linked to a goal and to the context in which the premise is available. The pair "two similar expressions" is not sufficient. From a proof, extract the verified support; from a path, extract the edges; from a workflow, extract the observations that justify the action's preconditions. Re-verify the result after conversion.

For difficult candidates, use real retrieval: identical predicates with other arguments, rules with the requested conclusion and a missing premise, older information about the same entity, and nearly valid routes. Mark separately the verified mismatch, non-use in a proof, and mere unknown. The negative chosen automatically by the miner is a proposal that must be verified or kept as explicit weak supervision.

Split conversations, documents, modules, and problems into groups before mining. Freeze the test and avoid nearly identical pairs across splits. Also record the recall of the first retrieval: a reranker cannot recover a premise absent from the batch. Train only after these checks, compare against structural heuristics and a linear model, then apply the [promotion and rollback procedure](collection.md).

For a new application, the coding agent must deliver three things separately: the semantic adapter, the result verifier, and the ranking data. These components have different contracts and tests. A larger model does not replace the first two.
