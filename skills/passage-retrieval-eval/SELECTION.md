# Frozen candidate selection

Based only on the 12 development queries, select `phrases` for held-out
comparison. The release scored 7, 10 and 10 at ranks 1, 5 and 10. The selected
candidate scored 8, 11 and 11, with named-decoy top-one hits falling from one
to zero. Two alternative versions using within-sentence term overlap reduced
development top-one recall. A version with additional frequency saturation
retained eight top-one hits and lost the late-rank gain.

The selected change weights adjacent terms by the geometric mean of their
inverse document frequencies and increases the matching phrase reward in
the lead. It also isolates a trailing alternative named by an explicit
contrast marker, while keeping queries with continued clauses intact. The
postings, passage records and per-query resource budgets stay the same. Code
and the production decision criteria are frozen before held-out evaluation.
