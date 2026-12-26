# ADR 0013: Pictures on wishes

Status: accepted, 2026-12-25

## Context

A picture says faster than a name what a wish is. Shops' pages name one; people have photos of their own. A picture is
also hostile input (decoders are a classic way in), can carry where it was taken, and, shown from the shop's address,
tells the shop who looks at which wish and when.

## Decision

- **Keepsake keeps a small copy** (one JPEG, at most 100 KB and 1024 pixels a side) with the wish. Nothing is shown from
  a shop's address, and it stays when the shop takes its own down.
- **The adder's device draws it anew**, the shop's and their own photos alike, on white, at most 640 pixels a side. The
  server decodes nothing: it takes the JPEG apart by its segments, keeps what shows it, and drops metadata, comments and
  anything after its end, whatever the device left in.
- **A shop's picture comes by a ticket.** Reading a link answers with a ticket for the picture its page names, never the
  address; the ticket is the reader's, once, for ten minutes. So nobody makes Keepsake fetch an address of their choice
  as a picture. It goes through the egress client under the page's own rules (ADR 0011): with a list of shops, the
  picture's host has to be on it too.
- **Sent as JSON** with a data address, one picture at a time as it comes near the screen: the API's seam and the page's
  policy (`img-src 'self' data:`) stay as they were, and lists stay light.
- **Whoever sees the wish sees its picture**; whoever may change the wish changes it.
- **Kids**: their parents decide, per kid, whether they add photos of their own (off to begin with). Shops' pictures come
  either way, and a parent still says yes to the wish with its picture.
- **Rows with a small picture**, the wish's first letter in colour when there is none (decided by the user, 2026-12-25).

## Consequences

- The backup grows by up to 100 KB for each wish with a picture.
- A kid who writes their own client could send a photo as if it were the shop's; it still waits for a parent's yes.
- Galaxus' picture server refused our test with a 403: such a wish gets its letter, or a photo of one's own.

**Amended** (2026-12-25, ADR 0019): a thank-you may carry one photo or drawing (`thank_you_picture`), kept and drawn
anew exactly as a wish's picture.
