// The decision records and the spec are read by people deciding, so a few promises about them are checked here:
// - the repository is public: no household fact is stated, and sample copy uses only approved neutral samples;
// - a source is cited by name, never by a line number that drifts;
// - an ADR that a later one amends says so, naming the later one;
// - a notice that touches the surprise says when it goes (ADR 0010, Gate surprise H1);
// - the welcome's `?l=` is read the way ADR 0015 reads a language tag.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const adrDir = join(root, 'docs/adr');
const adrs = new Map(readdirSync(adrDir).filter((f) => /^\d{4}-.*\.md$/.test(f)).map((f) => [f.slice(0, 4), readFileSync(join(adrDir, f), 'utf8')]));
const read = (p: string): string => readFileSync(join(root, p), 'utf8');
const docs = (): [string, string][] => [
  ...[...adrs].map(([n, s]): [string, string] => [`docs/adr/${n}`, s]),
  ...['docs/spec.md', 'docs/security.md', 'docs/i18n.md', 'README.md', 'contracts/edge-paths-v1.md'].map((p): [string, string] => [p, read(p)]),
];
/** Ordinary sentence words that the country-or-nationality grouping pattern would otherwise catch. */
const commonWords = new Set(['Each', 'Which', 'Such', 'Less', 'Much', 'Unless', 'Bless', 'Rich', 'Urban']);
/** Groupings named after a country or nationality ("XY family", "Somewhereish side"), common sentence words aside. */
const groupingsByOrigin = (s: string): string[] =>
  [...s.matchAll(/\b([A-Z]{2,3}|[A-Z][a-z]+(?:an|ish|ese|ss|ch)) (?:family|side|relatives|cousins)\b/g)]
    .filter((m) => !commonWords.has(m[1]!))
    .map((m) => m[0]);
/** The `**Amended**` paragraphs of an ADR, joined (each runs to the next blank line). */
const amended = (s: string): string => s.split(/\n\s*\n/).filter((p) => p.trimStart().startsWith('**Amended**')).join('\n');

/**
 * The bullets, table rows and paragraphs of a document that mention `term`, each on one line. Promises below are
 * checked as key terms within one such block, not as exact sentences, so rewording an ADR does not break them.
 */
const blocks = (s: string, term: string): string[] =>
  s
    .split(/\n(?=\s*(?:[-|#]|\d+\.)\s)|\n\s*\n/)
    .map((b) => b.replace(/\s+/g, ' '))
    .filter((b) => b.includes(term));
/** Some block mentioning `term` matches every one of `rest`. */
const promise = (s: string, term: string, ...rest: RegExp[]): void => {
  const found = blocks(s, term);
  expect(found.length, `no block mentions ${term}`).toBeGreaterThan(0);
  expect(found.some((b) => rest.every((r) => r.test(b))), `no block with ${term} also says ${rest.join(', ')}`).toBe(true);
};

describe('the docs', () => {
  it('state no household fact: who the family is or where its members live', () => {
    const facts = [/\bthe family reads\b/i, /\baunt in [A-Z]/, /\bfamily member in [A-Z]/, /\bgrandmother in [A-Z]/];
    for (const [p, s] of docs()) for (const f of facts) expect(s, `${p} ${f}`).not.toMatch(f);
  });

  it('use only approved neutral samples for zones, language tags and circle names, quoted or not', () => {
    // An allowlist: a zone, tag or circle name outside these sets fails, whatever it is, so the test names none.
    // Europe/Oslo and the Asia/Saigon alias of Asia/Ho_Chi_Minh are the spelling samples slice 0.2 adds to ADR 0017
    const zones = new Set(['Asia/Tokyo', 'Atlantic/Reykjavik', 'Pacific/Auckland', 'Etc/UTC', 'Europe/Oslo', 'Asia/Saigon', 'Asia/Ho_Chi_Minh']);
    const tags = new Set(['en-GB', 'fr-CA', 'de-AT']);
    const circles = new Set(['Family', 'Household', 'Cousins', 'Relatives abroad']);
    const zoneRe = /\b(?:Africa|America|Antarctica|Asia|Atlantic|Australia|Europe|Indian|Pacific|Etc)\/[A-Za-z_]+(?:\/[A-Za-z_]+)?/g;
    const tagRe = /(?<![\w-])[a-z]{2,3}[-_][A-Z]{2}(?![\w-])/g;
    let seenTags = 0;
    for (const [p, s] of docs()) {
      for (const z of s.match(zoneRe) ?? []) expect(zones, `${p} uses the zone ${z}`).toContain(z);
      for (const t of s.match(tagRe) ?? []) {
        seenTags++;
        // ADR 0011 (version 1) names a shop's page by its hreflang, which is not sample copy
        if (p === 'docs/adr/0011' && t === 'de-CH') continue;
        expect(tags, `${p} uses the language tag ${t}`).toContain(t.replace('_', '-'));
      }
    }
    expect(seenTags).toBeGreaterThan(3);
    // circle names, wherever the docs quote one: a circle "X", the chip row, kin and homes examples, a person's "In:" line
    const named: [string, string][] = [];
    for (const [p, raw] of docs()) {
      const s = raw.replace(/\s+/g, ' ');
      for (const m of s.matchAll(/\bcircle "([^"]+)"/g)) named.push([p, m[1]!]);
      for (const m of s.matchAll(/"All((?: · [^"·]+)+)"/g)) for (const n of m[1]!.split(' · ').slice(1)) named.push([p, n.trim()]);
      for (const m of s.matchAll(/\bkin \(([^)]*)\)/g)) for (const q of m[1]!.matchAll(/"([^"]+)"/g)) named.push([p, q[1]!]);
      for (const m of s.matchAll(/\bhomes \("([^"]+)"/g)) named.push([p, m[1]!]);
      for (const m of s.matchAll(/"In: ([^"·]+) · Change"/g)) for (const n of m[1]!.split(', ')) named.push([p, n.trim()]);
    }
    expect(named.length).toBeGreaterThan(6);
    for (const [p, n] of named) expect(circles, `${p} names the circle "${n}"`).toContain(n);
    // no grouping is named after a country or a nationality, and no role stands in as a sample relation
    for (const [p, s] of docs()) {
      for (const g of groupingsByOrigin(s)) expect.fail(`${p} names a grouping after a country or nationality: "${g}"`);
      expect(s.match(/\bgod(?:parent|mother|father)s?\b/i)?.[0], p).toBeUndefined();
      expect(s.match(/\bboth Mother's Days\b/i)?.[0], p).toBeUndefined();
    }
    // the neutral examples stay
    expect(adrs.get('0017')!).toMatch(/"Time zone: Automatic \(Reykjavík\)"/);
    expect(adrs.get('0017')!).toMatch(/"Time zone: \{zone\} \(set on the server\)"/);
    expect(adrs.get('0018')!).toMatch(/"All · Household · Relatives abroad"/);
    expect(read('docs/spec.md')).toMatch(/kin \("Cousins", "Relatives abroad"\)/);
  });

  it('catch a grouping named after a country or nationality, not an ordinary sentence start', () => {
    for (const ok of ['Each family', 'Which side', 'Such cousins', 'Less family', 'Much family']) expect(groupingsByOrigin(ok), ok).toEqual([]);
    for (const bad of ['XY family', 'Ruritanian side', 'Freedonish relatives', 'Elbonese cousins']) expect(groupingsByOrigin(bad), bad).toEqual([bad]);
  });

  it('compare a batch kind only with batch kinds that exist in the code', () => {
    // ADR 0019 once compared `suggestion_declined` with `claim_lost`, which arrives only with a later slice
    const kinds = read('apps/server/src/push/push.ts').match(/BATCH_KINDS[^\n]*?=[^;]*;/)?.[0] ?? '';
    for (const [p, s] of docs())
      for (const m of s.replace(/\s+/g, ' ').matchAll(/batch kind \(`BATCH_KINDS`\), like `(\w+)`/g)) expect(kinds, `${p} compares with \`${m[1]}\``).toContain(`'${m[1]}'`);
  });

  it('give festival dates as rules per supported country, not as one country next to another', () => {
    const s = adrs.get('0019')!.replace(/\s+/g, ' ');
    expect(s).toMatch(/computed rules for the countries Keepsake supports \(Easter and the days counted from it, each country's Mother's Day rule, Thanksgiving\)/);
    expect(s).not.toMatch(/Pentecost exception/);
    expect(s).not.toMatch(/another country's Mother's Day/);
  });

  it('vary the currency in price-typing samples, keeping the grouping formats as vectors', () => {
    const adr = adrs.get('0016')!.replace(/\s+/g, ' ');
    const spec = read('docs/spec.md').replace(/\s+/g, ' ');
    for (const v of ['"50.-"', '"1\'299.50"', '"1,29,900"']) {
      expect(adr).toContain(v);
      expect(spec).toContain(v);
    }
    expect(adr).toMatch(/"20 kr", "€20", "EUR 20", "20 CHF"/);
    expect(spec).toMatch(/"1,29,900", "€20", "20 kr"\./);
    expect(spec).not.toMatch(/"CHF 20"/);
  });

  it('call the kept person "they" in the security actors, as ADR 0018 does', () => {
    const row = read('docs/security.md').split('\n').find((l) => l.includes('**A new account naming itself as a kept person**'))!;
    expect(row).toMatch(/matching their name/);
    expect(row).toMatch(/one of their keepers/);
    expect(row).not.toMatch(/\bher\b/);
  });

  it('give two times for one instant in each sample of a time in two zones', () => {
    // Reykjavík is UTC+0 and Tokyo UTC+9 all year, so the pair holds in every season
    const s = adrs.get('0017')!.replace(/\s+/g, ' ');
    expect(s).toMatch(/"18:00 in Tokyo \(09:00 for you\)" for a reader in Reykjavík/);
    expect(s).toMatch(/a zone without one \(Asia\/Tokyo\)/);
    // a recipient on UTC+14 is as many hours ahead of the household as the ADR says
    expect(s).toMatch(/UTC\+14 in a UTC\+0 household could otherwise learn of a gift 14 hours early/);
    expect(s).toMatch(/\(14 hours for a UTC\+0 household, 26 for a UTC-12 one\)/);
  });

  it('cite source files by name, never by line number', () => {
    for (const [p, s] of docs()) expect(s, p).not.toMatch(/[\w/.-]+\.(?:ts|tsx|mjs|js):\d+/);
  });

  it('carry an Amended note on every ADR a version 2 ADR amends, naming it', () => {
    let pairs = 0;
    for (const [n, s] of adrs) {
      if (n < '0015') continue;
      // every ADR number in the sentence from "amends" to its full stop, so "Amends ADR 0008 (when) and ADR 0010" checks both
      for (const m of s.matchAll(/\b[Aa]mends ADRs? \d{4}[^.]*/g)) {
        for (const target of m[0].match(/\b00\d{2}\b/g)!) {
          pairs++;
          expect(adrs.has(target), `ADR ${n} amends missing ADR ${target}`).toBe(true);
          expect(amended(adrs.get(target)!), `ADR ${target} has no Amended note naming ADR ${n}`).toMatch(new RegExp(`\\b${n}\\b`));
        }
      }
    }
    expect(pairs).toBeGreaterThan(10);
    // the calendar feed changes with four of them, though none says "amends"
    const feed = amended(adrs.get('0012')!);
    for (const n of ['0015', '0017', '0018', '0019']) expect(feed, `ADR 0012 names ADR ${n}`).toMatch(new RegExp(`\\b${n}\\b`));
  });

  it('send `guest_thanked` with the morning batch, never at the next tick', () => {
    promise(adrs.get('0020')!, '`guest_thanked`', /batch kind/, /morning batch/, /never at the next tick/);
    promise(read('docs/security.md'), '`guest_thanked`', /batch kind/, /never at the next tick/);
  });

  it('send `suggestion_declined` with the morning batch, never at the next tick, since a kid may decline alone', () => {
    promise(adrs.get('0019')!, '`suggestion_declined`', /batch kind/, /morning batch/, /never at the next tick/, /whoever declined/);
    promise(adrs.get('0018')!, '`suggestion_declined`', /morning batch/, /never at the next tick/);
    promise(read('docs/security.md'), '**A kid acting alone**', /`suggestion_declined` is a batch kind/, /never at the next tick/);
  });

  it('keep a price-only currency pick: a target or budget currency is never picked', () => {
    promise(adrs.get('0016')!, 'pick another', /price only/);
    promise(read('docs/spec.md'), 'pick another', /a wish's price/);
  });

  it('quote amended spec lines as they still read', () => {
    const spec = read('docs/spec.md');
    // the quoted text must stand somewhere other than in the Amends line that quotes it
    const flat = spec.replace(/^Amends §.*$/gm, '').replace(/\s+/g, ' ');
    for (const m of spec.matchAll(/^Amends §\d+(?:'s)?[^"\n]*"([^"]+)"/gm)) {
      const quoted = m[1]!.split(' ... ');
      for (const part of quoted) expect(flat, `spec quotes "${part}"`).toContain(part);
    }
  });

  it('say the maker of a guest link shares a circle with every listed person, not merely `sees` them', () => {
    promise(adrs.get('0020')!, 'shared circle', /not `sees`/);
    promise(adrs.get('0018')!, 'make a guest link', /narrower than `sees`/);
  });

  it('say who sees that a guest link exists, and that it is narrower than `sees`', () => {
    // ADR 0018's one rule must not claim link existence goes through `sees`: ADR 0020's set is grown-ups only
    promise(adrs.get('0018')!, 'guest link exists', /narrower than `sees`/, /grown-ups only/, /never a listed person/);
  });

  it('say which rule wins when a listed kid\'s parent is also on the link', () => {
    const adr = adrs.get('0020')!;
    promise(adr, "listed kid's listed parent", /never by a listed person/);
    promise(adr, 'A listed parent of a listed kid', /safeguard comes first/, /omits themselves/, /label/, /`PATCH \/links\/:linkId`/);
    const spec = read('docs/spec.md');
    promise(spec, "listed kid's listed parent", /never by someone on it/);
    promise(spec, "safeguard comes first", /listed kid's parent is on the link/);
    const security = read('docs/security.md');
    promise(security, '| Several people on one link |', /added later through `PATCH \/links\/:linkId`/);
    promise(security, '| Who sees that a link exists |', /never a listed person/, /except a listed kid's listed parent/);
  });

  it('point §2 Kids at §18 now that any grown-up sharing a circle may make a kid\'s link', () => {
    const spec = read('docs/spec.md');
    promise(spec, '**Kids**', /parent's link/, /shares a circle with the kid/, /§18/);
    expect(spec).toMatch(/^Amends §2 Guests, §2 Kids/m);
  });

  it('list a newcomer naming itself as a kept person among the security actors', () => {
    promise(read('docs/security.md'), '**A new account naming itself as a kept person**', /keepers or an admin says yes/);
  });

  it('say whether `VISIT_HOURS` stays now that a visit is a new device', () => {
    promise(adrs.get('0020')!, '`VISIT_HOURS`', /stays/);
  });

  it('leave a visit limit above two devices open for the owner, not offered as if it worked', () => {
    promise(adrs.get('0020')!, 'two-device', /Open until the owner decides/, /above 2 has no effect/);
  });

  it('keep the reveal from moving earlier when a recipient changes their own zone', () => {
    // a recipient controls their zone; the rules read one held for 48 hours, a kid never moves it, the rest is bounded
    const adr = adrs.get('0017')!;
    promise(adr, '**rule zone**', /`revealed`, `isOver`, `settleDue` and `say_thanks`/, /held for 48 hours/, /displays/);
    promise(adr, '**rule zone**', /A kid's rule zone is the household's or a zone a parent chose/, /`kid_did`/);
    promise(adr, '**Known and accepted**', /48 hours ahead/, /UTC\+14/, /nobody else's reveal moves/);
    promise(read('docs/security.md'), '**A recipient moving their own zone**', /rule zone/, /48 hours/, /kid/, /known and accepted/, /ADR 0017/);
    const spec = read('docs/spec.md');
    promise(spec, 'only ever moves later', /held for 48 hours|have held for 48 hours/, /§13/);
    promise(spec, "received on its person's own day", /48 hours/, /a kid's own change never moves it/);
  });

  it("keep a question's delivery from narrowing when it was asked when the asked person moves their zone", () => {
    // deliver_at reads the asked person's rule zone, so a zone kept just before midnight can't time each ask
    const adr = adrs.get('0017')!;
    promise(adr, "**A question's delivery reads the rule zone too**", /`deliver_at`/, /rule zone/, /held for 48 hours/, /never the newest zone/);
    promise(adr, "**A question's delivery reads the rule zone too**", /at most once in 48 hours/, /which day it was asked on/);
    promise(adr, "**A kid's question**", /kid's rule zone/, /one instant for all of them/);
    promise(read('docs/security.md'), '**An asked person moving their own zone**', /`deliver_at`/, /rule zone/, /48 hours/, /kid's question/, /ADR 0008/);
    promise(read('docs/spec.md'), "question arrives at the asked person's 08:00", /rule zone/, /less than a day/, /kid's question/);
  });

  it("record in ADR 0009 what a guest on a kid's list learns of who answers for the kid", () => {
    // GuestPage.answeredBy (slice 2.1) widens "no household or other people": kind and number only, never a name
    promise(adrs.get('0009')!, '**What a guest sees**', /`GuestPage\.answeredBy`/, /kind and number only/, /never a name/, /no Ask/);
  });

  it('read the welcome\'s `?l=` on its first part, as ADR 0015 does', () => {
    const edge = read('contracts/edge-paths-v1.md').replace(/\s+/g, ' ');
    expect(edge).toMatch(/matched on its first part \("fr-CA" is `fr`/);
    expect(edge).not.toMatch(/`ml`; ADR 0015\)\. Any other value is ignored/);
  });
});
