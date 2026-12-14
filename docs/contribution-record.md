# Contribution records and mentoring

A contribution record is derived on read from registered events, accepted volunteer roles, and events published by the student for a club. The event total counts distinct events across these sources. Half-year semester filters use January–June and July–December. Attendance remains a device-local simulation. Shared mode reports zero hours and points and has no attendance confirmation command.

| Viewer | Server-authorized access |
| --- | --- |
| Student | Their own activity, assigned mentor and per-club sharing choices |
| Assigned faculty mentor | A summary of each current mentee's activity. Reassignment ends the previous mentor's access. |
| Department head | Counts for their assigned departments, and the college mentor assignment directory |
| Super admin | College mentor assignment directory |
| Club lead | A student's summary only while that student grants consent to that specific club and the viewer holds its lead role |

Sharing links carry student and club identifiers. The server checks both the active consent and club membership on each read. A link by itself grants no access. Consent changes append an audit entry and atomically update the effective grant. Summary responses omit scan evidence, device identifiers and location.

HODs and super admins select active college students and a faculty member. One batch closes prior assignments and creates dated replacements. The new record identifies the actor. A partial unique index enforces at most one active assignment per student. The migration retains the original table, imports distinct single-mentor assignments, and closes ambiguous legacy assignments for the administrator to resolve. Legacy rows have an unknown assigner and the migration date as their import date.

The simulated college starts with 28 mentees assigned to Prof. Kavya. Asha and Ravi can be assigned in the HOD workspace. The event coordinator's confirmation releases the simulated result. A mentor can acknowledge one result or all of their mentees' results for an event. The local audit records mentor, student, result ID and timestamp. Acknowledgment leaves minutes and coordinator decisions intact.

Student directories, mentor roster and shared activity use keyset pagination. Record queries select only the authorized student's rows. Department totals and student event totals are computed in the database.

## Next step

Club role applications can consume explicitly shared contribution summaries in a later milestone.

Semester dates follow the event calendar date. A mentor's acknowledgment records their review and never grants additional credit. Only coordinator-confirmed demo shifts contribute attendance minutes. Repeating a bulk acknowledgment adds no duplicate entries.
