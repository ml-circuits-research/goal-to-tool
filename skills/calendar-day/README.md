# Normalize a civil calendar day

The pure `reason.calendar-day` capability consumes three declared inputs.
`monthLabel` resolves against the closed SOP month vocabulary, `day` is an
integer in the range 1–31, and `year` is an integer in the range 1–9999.
The result is an exact proleptic Gregorian day in `YYYY-MM-DD` form. A valid
result establishes the entailed `calendar-day` fact and carries the original
three values. Invalid input produces a scoped partial obstruction and leaves
the date unbound. A compatible provider can try the same obligation.

The reusable query binding selects the date output and maps the native query
roles to the three scalar fields. Ordinary tool contracts determine which
provider can satisfy it. Calendar receipts are turn-local, so a new request
establishes fresh normalization evidence even when the source identity and
collection can be reused from previous observations.

The typed collection-extremum consumer recognizes the pinned reader's
month-label wire with two ordered quoted `property` values (day, four-digit
year). It accounts for those exact slots, the comparison and the surrounding
source and collection criteria before lowering. The existing literal ISO-day
wire continues to work directly. Arithmetic, month-only and year-only wires
cannot bind an exact date through this projection. Additional constraints stay
open. No raw utterance enters the calendar capability.
