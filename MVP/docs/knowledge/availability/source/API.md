# Availability helpers

These are ordinary pure JavaScript functions. They accept native values, return native values, and have no SOP dependency or external effects.

`mergeWindows(windows)` accepts a list of records containing `begin` and `finish`. Values are integer minutes after midnight, range 0 through 1440, and finish must be greater than begin. Windows are half-open intervals. It sorts and merges overlapping or adjacent windows without mutating the caller's records. A successful return has kind `ok`, a merged `windows` list and `minutesTotal`. Invalid input returns kind `invalid` with an explicit reason. An empty list is valid.

`earliestSlot(windows, duration)` accepts windows with the same meaning and an integer duration in minutes between 1 and 1440. Its windows must already be sorted and merged: overlapping, adjacent, or unsorted intervals return kind `invalid` with reason `windows-not-normalized`. It chooses the earliest start in any available continuous window long enough for that duration. A return of kind `chosen` contains `begin` and `finish`. Kind `none` means no slot fits in these supplied windows. Other invalid inputs return kind `invalid` with an explicit reason.

`renderSlot(begin, finish)` returns one English sentence. Invalid boundaries throw RangeError. It performs no scheduling operation and does not reserve a resource.

The module describes availability within one abstract day. It performs no time-zone conversion, appointment creation, date inference, or access to a remote calendar.
