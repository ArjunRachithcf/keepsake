# ADR 0011: Add a wish from a shop link, through one hardened egress

Status: **Proposed** · 2026-11-25 (M5, decided by default, open to change)

**Context**: spec §8 (2026-11-24): "Add from a link: later (M5), only through a hardened egress; typed wishes first".
Until M5 the server opened no connection at all (an architecture test said so). A shop page is hostile input, and a
fetch of an address someone typed is the classic server-side request forgery: the router, the HomersLab edge, a
neighbour container, the cloud metadata address.

**Decision**: Philobiblos' egress pattern (its ADR 0009, `apps/server/src/net/egress.ts`), ported from Philobiblos
commit `1c8fbc8` (philobiblos#10, M3 b), and nothing else. Keepsake keeps its own copy (no shared package yet); a fix
to either is checked against the other.

- **One HTTP client** (`apps/server/src/net/egress.ts`) for the whole server; the architecture test allows `http`,
  `https`, `dns` and the like in that file only, no `fetch`, no HTTP library, and only the push queue (ADR 0010) and
  this feature use it.
- **Which shops** (changed 2026-12-24, below): `KEEPSAKE_SHOP_HOSTS`, from the environment only (a security setting
  never lives in the database, spec §10). Standalone: any public shop unless it says otherwise; exact host names, only
  those; `off`, none (the screens do not offer it, and no page is ever fetched). Under a home server's edge: the listed ones, none by
  default; `*` there too means any public shop, said by whoever runs it (2026-12-25), with every guard below. `KEEPSAKE_EGRESS=off` turns all egress off (no push either).
- **https on 443 only**, no credentials, never an IP address; the name resolved by the client and the connection made
  to the address that was checked (no second lookup for DNS rebinding); every address the name resolves to must be
  public (IANA's special-purpose ranges refused, IPv6 global unicast only, v4-mapped addresses as their v4).
- **Redirects**: at most 3, each to a listed shop (so `shop.ch` → `www.shop.ch` works when both are listed), https,
  checked and resolved again.
- **Limits**: no compression, `text/html` only, 2 MB counted as it arrives (a longer page is cut there, not refused: what a page says of its
  product is near its start, and big shops' pages are long), 10 s for the whole exchange (the lookups and
  redirects included), an honest User-Agent (`Keepsake/<version>`), no cookies, no Referer.
- **Read as text**, by plain scanning (no regular expression runs over the page, at most 2000 tags of a kind, a tag of
  at most 3000 characters, a JSON-LD block of at most 100 KB): no DOM, no script, no style, nothing the page names is fetched
  but its product's picture, never decoded here (ADR 0013; so no image decoder and no media worker are needed). A few fields only: the product's name and price from its JSON-LD (schema.org
  `Product`) or its Open Graph and product meta tags, else its `<title>`; entities decoded, control and format
  characters dropped, the name cut to 120 characters, the price kept only in the household's currency (otherwise it is
  shown as the page states it).
- **Nothing is stored**: `POST /api/link-preview` answers a proposal the person reads and changes; they save it as any
  typed wish (`POST /api/wishes`), with the link they pasted. A wish's link is still never fetched by itself.
- **Every failure** is one of two fixed refusals (the address is not one Keepsake reads, "the page
  could not be read"): never the page's own words.
- **Who**: someone of the household (never a guest); 30 pages an hour and one at a time per person, 4 at once in all.

**Deliberate differences from Philobiblos' client at `1c8fbc8`** (PR #12 review, N1):

- **Redirects** may go to any host on the same list (Philobiblos: the same host, or targets its rule names, e.g. covers
  to the Internet Archive). A shop's `shop.ch` → `www.shop.ch` needs both listed; nothing outside the list is reached.
- **No http and no private hosts**: Philobiblos' `scheme: 'http'` and `privateOk` (its Ollama on the home network) are
  left out; every Keepsake host is public and https on 443.
- **Two kinds of answer**: `html` (a shop page, 2 MB) and `push` (a push service: only the status is read, the body is
  never read, and a 2xx with a large body is still a 2xx); no `json` or `image` (no pictures are fetched).
- **Header order**: the caller's headers first, then the client's own (User-Agent, Accept, no compression, length), so a
  caller cannot replace them, as in Philobiblos.
- **Tested over TLS**: the tests run a real https server with a CA, certificates and keys made at test time
  (`test/tls.ts`; none committed), and check that a wrong name, an untrusted issuer or a missing CA is refused. There is
  no plain-http switch for tests.
- **Web Push** (RFC 8291 and 8292 with `node:crypto`) is written anew for Keepsake rather than taken from
  Philobiblos' `src/push`, and tested against RFC 8291 Appendix A byte for byte.

**Consequences**: the server now has one way out, for two purposes. The HomersLab manifest names its egress as Philobiblos does: the
household's shops as `'${KEEPSAKE_SHOP_HOSTS}'` in `egress`, the push services in `push_egress`. Accepted: the shop learns the household's address and that someone looked at the
item; a listed shop's page can still say anything about itself, which the person sees before saving.

**Any public shop** (decided by the user, 2026-12-24): a list of shops nobody had filled in meant that a pasted link
filled in nothing. Standalone now reads any public shop by default. What held for a listed shop holds for every host,
at the first request and at each redirect: https on 443, a name and never an address, every resolved address public,
the connection made to the address checked. Without a list to stand behind, three more guards:

- **No home names**: a name without a dot, and `localhost`, `local`, `lan`, `internal`, `home.arpa` and their like are
  refused before any lookup.
- **Not Keepsake's own neighbourhood**: its own host, that host's parent domain and everything under it (the
  household's other services) are refused; under a shared suffix (`co.uk`) only its own name and what is under it.
- **IPv4 only**: a home's IPv6 addresses are global ones, so "public" says nothing about whose they are.

Accepted: a member can make the server fetch any public https page, as text, 30 an hour, and learn at most a product's
name and price from it; the household's own public IPv4 address, reached by a name that is none of the above, is not
told apart from a shop (the answer still gives away no more than that).

**More pages understood** (same day): schema.org types written as addresses, `ProductGroup` with the variant the link
names (`?variant=`, `sku`, `pid`), prices in a `priceSpecification` or nested offers. A page that keeps robots out
("Just a moment…") is not taken for a product's name.

**Galaxus and Digitec** (same day; the user: "the most commonly used website in Switzerland"): both answer every program
that reads a page with "Access denied". Keepsake does not pretend to be a browser. Galaxus runs a product search for
assistants (`mcp.galaxus.ch`, MCP over https, no key or account), and Keepsake asks that (`wishes/galaxus.ts`): it
searches the words in the link and takes only the result with the link's own product number, so a product that merely
looks alike is never filled in. Measured: 48 of 48 links in four languages found. It goes through the same client, to that one
host, as JSON (512 KB at most), and says who is asking. Galaxus learns what it would from the page. When `KEEPSAKE_SHOP_HOSTS`
lists shops, `mcp.galaxus.ch` must be listed beside `www.galaxus.ch`. Accepted: it is not a documented interface with a
promise, so it can change or close; then the name in the link's address is what is left, as before.

**Read when it is pasted** (same day): the web app asks for the page as soon as a link stands in the box, without a
press; the name written in the link's own address shows at once and needs no page. What someone typed is never replaced,
and a page that cannot be read stops nobody.

**Better prices** (2026-12-25; the user: "better price finding from links"): what a thing costs now, or nothing. A
crossed-out or recommended price is taken only when there is no other, a 0 never, a sale price before the price it was
(unless the sale has dates: it may be over). Of several products on a page, the one with the link's own address, else
the first that does not stand in a list; another product's price is never used, and a page of many products gives only
its title. Also read: a price in the page's visible parts (`itemprop="price"`), only when the page says a single one;
JSON-LD with line breaks inside its texts; a currency written with the amount ("CHF 25.–", "25 €", never "$" alone).
Measured: 10 of 10 Transa products, name and price.

**The price where you pay** (same day; Motel a Miio is the user's benchmark): its page answers 479.00 EUR, which a
household in francs cannot use, and names its page for Switzerland (`hreflang="de-CH"`), where the same set is 619.00
CHF. So when a page's price is in another currency, the page it names for a country that pays in the household's is read
too: one more page at most, on the same shop only (its name under any ending: `shop.de`, `shop.ch`), through the same
client with every check of the first, and only its price is taken. Never a converted price: shops set their own.

**Its picture** (2026-12-25): the picture a page names is fetched too, for the reader's device to draw anew: ADR 0013.

**Amended** (2026-12-25, ADR 0016): the preview keeps the page's price in its own currency instead of dropping it;
the look-up of the page for the household's country stays. The client name sent everywhere is the generic
`Keepsake/<version>`.
