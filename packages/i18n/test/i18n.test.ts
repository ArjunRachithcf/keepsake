// The catalogues' ICU subset, the lookup (kid variant, English for what a language lacks), the pseudo-locale, which
// language a page uses (ADR 0015), and the French typography and register every catalogue keeps (the parity with
// English is checks.test.ts).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LANGUAGES } from '@keepsake/contracts';
import { en, languageOfTag, MessageError, parse, placeholders, pseudo, READY, LANGUAGE_NAMES, render, renderText, resolveLanguage, tagsOf, translator, type Catalogue } from '../src/index';
import { fr } from '../locales/fr';
import { de } from '../locales/de';
import { hi } from '../locales/hi';
import { ml } from '../locales/ml';

const text = (src: string, params = {}, locale = 'en-GB') => renderText(parse(src), params, { locale });

describe('the ICU subset', () => {
  it('fills named placeholders, and leaves a missing one visible', () => {
    expect(text('Added to {celebration}', { celebration: 'Christmas' })).toBe('Added to Christmas');
    expect(text('Added to {celebration}')).toBe('Added to {celebration}');
  });

  it('writes plurals by the language\'s rules, with exact matches first and # as the number', () => {
    const src = '{n, plural, =0 {no wishes} one {# wish} other {# wishes}}';
    expect([0, 1, 2, 1299].map((n) => text(src, { n }))).toEqual(['no wishes', '1 wish', '2 wishes', '1,299 wishes']);
    // French: 0 and 1 are "one"; 1 000 000 is "many"; numbers in the language's own grouping
    const fr = '{n, plural, one {# souhait} many {# de souhaits} other {# souhaits}}';
    expect([0, 1, 2, 1_000_000].map((n) => text(fr, { n }, 'fr')).map((s) => s.replace(/\s/g, ' '))).toEqual(['0 souhait', '1 souhait', '2 souhaits', '1 000 000 de souhaits']);
  });

  it('writes ordinals with selectordinal', () => {
    const src = '{n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}';
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map((n) => text(src, { n }))).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th']);
  });

  it('chooses with select, "other" for anything else', () => {
    const src = '{kind, select, birthday {a birthday} other {a celebration}}';
    expect([text(src, { kind: 'birthday' }), text(src, { kind: 'festival' })]).toEqual(['a birthday', 'a celebration']);
  });

  it('nests: a plural inside a select, # inside a tag inside a plural', () => {
    const src = '{who, select, me {{n, plural, one {You have <b>#</b> wish} other {You have <b>#</b> wishes}}} other {{name} has {n}}}';
    expect(text(src, { who: 'me', n: 3 })).toBe('You have 3 wishes');
    expect(text(src, { who: 'x', name: 'Robin', n: 3 })).toBe('Robin has 3');
  });

  it('elides French "de" before a vowel or an h, and leaves other languages\' names alone', () => {
    const src = 'L’anniversaire {name, de}';
    expect(['Léo', 'Anne', 'Héloïse', 'Yann'].map((name) => text(src, { name }, 'fr'))).toEqual(['L’anniversaire de Léo', 'L’anniversaire d’Anne', 'L’anniversaire d’Héloïse', 'L’anniversaire d’Yann']);
    expect(text('{name, de}', { name: 'Anne' }, 'en-GB')).toBe('Anne');
  });

  it('gives tags to the page to make, and keeps only their words in plain text', () => {
    const nodes = parse('Ask <link>someone in the family</link>, <b>{name}</b>.');
    expect(renderText(nodes, { name: 'Robin' }, { locale: 'en-GB' })).toBe('Ask someone in the family, Robin.');
    const out = render<{ a?: string; b?: string }>(nodes, { name: 'Robin' }, { locale: 'en-GB', tags: { link: (c) => ({ a: c.join('') }), b: (c) => ({ b: c.join('') }) } });
    expect(out).toEqual(['Ask ', { a: 'someone in the family' }, ', ', { b: 'Robin' }, '.']);
    expect([...tagsOf(nodes)]).toEqual(['link', 'b']);
  });

  it('keeps apostrophes as ICU does: plain text, \'\' for one, and quoting before a brace', () => {
    expect(text("Robin's list")).toBe("Robin's list");
    expect(text("It''s {name}", { name: 'here' })).toBe("It's here");
    expect(text("Type '{name}' literally")).toBe('Type {name} literally');
    expect(text('Qu’en pensez-vous ?')).toBe('Qu’en pensez-vous ?');
  });

  it('writes numbers with Latin digits in every language', () => {
    for (const c of [en, fr, de, hi, ml]) expect(text('{n}', { n: 1234567 }, c.locale), c.code).toMatch(/^1[\d\s.,\u202f\u00a0’']*7$/);
    // without the -u-nu-latn a browser may pick a native numbering for some locales; ours never does
    expect(text('{n}', { n: 2027 }, ml.locale)).toBe('2,027');
  });

  it('refuses what is not in the subset, naming the place', () => {
    for (const bad of ['{n, plural, one {x}}', '{n, number}', '{name', 'a } b', '<b>x', 'x</b>', "'{oops"]) expect(() => parse(bad), bad).toThrow(MessageError);
  });

  it('names a message\'s placeholders, those inside plurals and selects too', () => {
    expect([...placeholders(parse('{a} {n, plural, one {# {b}} other {{c}}} {k, select, x {{d, de}} other {}}'))].sort()).toEqual(['a', 'b', 'c', 'd', 'k', 'n']);
  });
});

describe('looking a message up', () => {
  const base: Catalogue = { code: 'en', locale: 'en-GB', dir: 'ltr', name: 'English', beta: false, messages: { hi: 'Hello {name}', 'hi@kid': 'Hi {name}', only: 'Only in English {n, plural, one {# wish} other {# wishes}}' } };
  const other: Catalogue = { code: 'fr', locale: 'fr', dir: 'ltr', name: 'Français', beta: false, messages: { hi: 'Bonjour {name}' } };

  it('uses the kid variant for a kid, the plain message otherwise', () => {
    expect(translator(base, base, { kid: true }).text('hi', { name: 'Léo' })).toBe('Hi Léo');
    expect(translator(base, base, { kid: false }).text('hi', { name: 'Léo' })).toBe('Hello Léo');
  });

  it('prefers the reader\'s language over the register: a language without the kid variant uses its plain message', () => {
    expect(translator(other, base, { kid: true }).text('hi', { name: 'Léo' })).toBe('Bonjour Léo');
  });

  it('shows English (with English plurals) for a key a language does not have yet, and the key for one nobody has', () => {
    expect(translator(other, base, { kid: false }).text('only', { n: 1 })).toBe('Only in English 1 wish');
    expect(translator(other, base, { kid: false }).text('nowhere')).toBe('nowhere');
  });

  it('the pseudo-locale accents, lengthens and brackets the words, not the values', () => {
    const s = translator(pseudo, en, { kid: false }).text('shell.account', { name: 'Robin' });
    expect(s.startsWith('[Robin, ýöür')).toBe(true);
    expect(s.endsWith(']')).toBe(true);
    expect(s.length).toBeGreaterThan('Robin, your account'.length * 1.2);
  });
});

describe('which language a page uses (ADR 0015)', () => {
  const none = { device: null, browser: [] as string[] };
  it('matches a tag on its first part, case ignored, and skips any other', () => {
    expect(['fr-BE', 'ML-in', 'de', 'hi_IN', 'en-US', 'pt-BR', 'f', '', null].map(languageOfTag)).toEqual(['fr', 'ml', 'de', 'hi', 'en', null, null, null, null]);
  });

  it('signed in: the saved language, whatever the device and the browser say', () => {
    expect(resolveLanguage({ as: 'signed-in', saved: 'ml' }, { device: 'fr', browser: ['de'] })).toBe('ml');
    // none saved: the device's choice (saved to the person at this sign-in), then the browser
    expect(resolveLanguage({ as: 'signed-in', saved: null }, { device: 'fr', browser: ['de'] })).toBe('fr');
    expect(resolveLanguage({ as: 'signed-in', saved: null }, { device: null, browser: ['de-AT'] })).toBe('de');
  });

  it('a guest: the device\'s choice, then the link\'s language', () => {
    expect(resolveLanguage({ as: 'guest', link: 'fr' }, { device: 'hi', browser: ['de'] })).toBe('hi');
    expect(resolveLanguage({ as: 'guest', link: 'fr' }, { device: null, browser: ['de'] })).toBe('fr');
    expect(resolveLanguage({ as: 'guest', link: null }, { device: null, browser: ['de'] })).toBe('de');
  });

  it('signed out: the device\'s choice, then ?l=, then the browser\'s languages in order, then English', () => {
    expect(resolveLanguage({ as: 'signed-out', query: 'fr' }, { device: 'ml', browser: ['de'] })).toBe('ml');
    expect(resolveLanguage({ as: 'signed-out', query: 'fr' }, { device: null, browser: ['de'] })).toBe('fr');
    expect(resolveLanguage({ as: 'signed-out', query: 'xx' }, { device: null, browser: ['pt-BR', 'de-AT', 'fr'] })).toBe('de');
    expect(resolveLanguage({ as: 'signed-out', query: null }, { device: 'klingon', browser: ['pt'] })).toBe('en');
    expect(resolveLanguage({ as: 'signed-out', query: null }, none)).toBe('en');
  });

  it('a browser\'s preference picks only a ready language; a beta one only when chosen on purpose', () => {
    const ready = READY;
    // review 0.4 #2: a browser set to Malayalam or Hindi gets English (marked lang="en"), not English text marked ml
    expect(resolveLanguage({ as: 'signed-out', query: null }, { device: null, browser: ['ml-IN', 'en-US'], ready })).toBe('en');
    // final review 0.4: French too, until the screens are in French (2.1-2.4); its catalogue being complete is not enough
    expect(resolveLanguage({ as: 'signed-out', query: null }, { device: null, browser: ['hi', 'de', 'fr-BE'], ready })).toBe('en');
    expect(resolveLanguage({ as: 'signed-in', saved: null }, { device: null, browser: ['fr-FR'], ready })).toBe('en');
    expect(resolveLanguage({ as: 'guest', link: null }, { device: null, browser: ['fr'], ready })).toBe('en');
    // chosen on purpose, French is used
    expect(resolveLanguage({ as: 'signed-out', query: 'fr' }, { device: null, browser: ['en'], ready })).toBe('fr');
    expect(resolveLanguage({ as: 'signed-in', saved: 'fr' }, { device: null, browser: ['en'], ready })).toBe('fr');
    expect(resolveLanguage({ as: 'signed-in', saved: null }, { device: null, browser: ['de-AT'], ready })).toBe('en');
    expect(resolveLanguage({ as: 'guest', link: null }, { device: null, browser: ['de'], ready })).toBe('en');
    // chosen on purpose: the device's choice, ?l=, a saved language, a link's
    expect(resolveLanguage({ as: 'signed-out', query: 'hi' }, { device: null, browser: ['fr'], ready })).toBe('hi');
    expect(resolveLanguage({ as: 'signed-out', query: null }, { device: 'ml', browser: ['fr'], ready })).toBe('ml');
    expect(resolveLanguage({ as: 'signed-in', saved: 'de' }, { device: null, browser: ['fr'], ready })).toBe('de');
    expect(resolveLanguage({ as: 'guest', link: 'hi' }, { device: null, browser: ['fr'], ready })).toBe('hi');
  });
});

describe('every catalogue: its language, French typography and register (docs/i18n.md)', () => {
  const all = { en, fr, de, hi, ml } as Record<string, Catalogue>;
  it('there is one catalogue per language, each saying its code, its direction and its own name', () => {
    expect(Object.keys(all)).toEqual([...LANGUAGES]);
    for (const [code, c] of Object.entries(all)) {
      expect(c.code).toBe(code);
      expect(c.dir).toBe('ltr');
      expect(c.locale.startsWith(code === 'en' ? 'en-GB' : code)).toBe(true);
      expect(c.locale).toMatch(/-u-nu-latn$/);
    }
    expect([hi.name, ml.name]).toEqual(['हिन्दी', 'മലയാളം']);
    // the picker's names (LANGUAGE_NAMES) are the catalogues' own
    expect(Object.fromEntries(Object.entries(all).map(([code, c]) => [code, c.name]))).toEqual(LANGUAGE_NAMES);
    // English and French ship; the others are beta until a native reader has checked them
    expect(Object.values(all).map((c) => c.beta)).toEqual([false, false, true, true, true]);
    // a browser's preference picks only languages the screens are in: English until the sweep (2.1-2.4) completes
    // French; a ready language is never a beta catalogue
    expect([...READY]).toEqual(['en']);
    for (const l of READY) expect(all[l]!.beta, l).toBe(false);
  });

  it('every catalogue\'s notifications hint quotes the push\'s words exactly as the push shows them (slice 2.7)', () => {
    for (const [code, c] of Object.entries(all)) {
      const m = c.messages as Record<string, string | undefined>;
      expect(m['push.title'], code).toBe('Keepsake');
      expect(m['push.body'], code).toBeTruthy();
      expect(m['account.notifyHint'], code).toContain(m['push.body']);
    }
  });

  // the same keys, placeholders, tags, select options and plural categories as English, and that every message parses:
  // checks.test.ts (slice 2.6a)

  // docs/i18n.md: a narrow screen never leaves "?" alone on a line. The keys written since the rule; the sweep (2.1–2.4)
  // adds the rest of the catalogue's prefixes as it touches them (2.1: the guest journey's; 2.2: the pages before an
  // account and the birthday asked first; 2.3: daily use; 2.4: hosting and admin)
  const NO_BREAK_FROM = ['welcome.', 'guest.', 'claim.', 'when.', 'gift.', 'ask.', 'question.', 'idea.', 'calendar.', 'picture.', 'profile.',
    'sheet.', 'refusal.', 'error.', 'chip.', 'group.', 'amount.', 'clock.', 'format.', 'textSize.',
    'signIn.', 'enrol.', 'passkey.', 'askBirthday.', 'birthdayForm.', 'shell.',
    // 2.3: daily use, with the keys of the shared pieces it shows (the plus, toasts, notices, a person's parents)
    'tab.', 'plus.', 'toast.', 'removed.', 'suggest.', 'suggested.', 'notice.', 'received.', 'photos.', 'person.', 'parents.', 'family.',
    'signOut.', 'wishForm.', 'wish.', 'price.', 'account.', 'glass.', 'motion.', 'zone.', 'role.', 'saidNo.', 'birthday.', 'wishes.', 'next.',
    'countdown.', 'sameDay.', 'remind.', 'unwrap.', 'made.', 'adding.', 'thanks.', 'lists.', 'coming.', 'year.',
    // 2.4: the draw, the day to celebrate on, guest links, a celebration's form, adding a child, the import, Family settings
    'draw.', 'days.', 'links.', 'celebrationForm.', 'child.', 'newPerson.', 'signInLink.', 'import.', 'household.', 'settings.', 'currency.', 'budget.',
    // 4.2: circles on screen and where parcels go
    'circles.', 'parcels.',
    // 4.6c: a kid's "I'm making or buying something"
    'making.',
    // 4.7: names on a person's page
    'names.',
    // 6.2c: the public holiday calendars in Family settings
    'holidays.'];
  it('French puts a no-break space, never a plain one, before ? ! ; : and inside « » in the keys that follow the rule', () => {
    const checked = Object.entries(fr.messages).filter(([k]) => NO_BREAK_FROM.some((p) => k.startsWith(p)));
    expect(checked.length).toBeGreaterThan(0);
    for (const [k, m] of checked) {
      expect(m, k).not.toMatch(/[ \t][?!;:»]/);
      expect(m, k).not.toMatch(/«[ \t]/);
    }
    expect(fr.messages['welcome.linkTitle']).toBe('Vous avez reçu un lien\u00a0?');
    expect(fr.messages['claim.taken']).toBe('C’est noté\u00a0: vous offrez «\u00a0{wish}\u00a0» à {name}.');
  });

  // slice 2.3 final review: a kid variant is there to say "tu"; one that still says "vous" (a plural one, to twins
  // on one birthday) fails the kid's day in French, and a screen reader hears whole French after a copy
  it('French kid variants never say "vous", "votre" or "vos", the plural "vous" included', () => {
    const formal = Object.entries(fr.messages).filter(([k, m]) => k.endsWith('@kid') && /(^|[^\p{L}])(vous|votre|vos|vôtre)([^\p{L}]|$)/iu.test(m ?? '')).map(([k]) => k);
    expect(formal).toEqual([]);
    expect(text(fr.messages['lists.whatYouAnd@kid']!, { names: 'Léo' }, 'fr')).toBe('Ce qui ferait plaisir à toi et à Léo');
    expect(text(fr.messages['made.copied']!, {}, 'fr')).toBe('Copié, l’adresse');
    expect(text(fr.messages['account.passkeyUsed']!, { date: '25 nov.' }, 'fr')).toBe('Utilisée le 25 nov.');
  });

  // slice 4.6b final review: Keepsake stores no gender, so a sentence about a person is written around agreement
  // (docs/i18n.md), never with an inclusive ending ("déconnecté·e", "ami(e)") or "lui ou elle"; the middle dot as a
  // separator between spaces ("{name} · {amount}") stays
  it('no catalogue agrees with a person\'s gender through an inclusive ending or both forms with a slash, and French never says "lui ou elle"', () => {
    const inclusive = /\p{L}·\p{L}|\p{L}\((e|es|ne|le)\)|\b(il|elle|lui) ou (elle|il|lui)\b/iu;
    const found = [fr, de, hi, ml].flatMap((c) => Object.entries(c.messages).filter(([, m]) => inclusive.test(m ?? '')).map(([k]) => `${c.code} ${k}`));
    expect(found).toEqual([]);
    // slice 2.6a review: nor with both forms side by side ("लाऊँगा / लाऊँगी", "Freund/in"); no message has a slash
    // between letters, so any slash between two words is refused
    const slashed = /\p{L}\p{M}*\s?\/\s?\p{L}/u;
    expect(slashed.test('लाऊँगा / लाऊँगी') && slashed.test('Freund/in') && !slashed.test('{name} / {amount}')).toBe(true);
    const both = [en, fr, de, hi, ml].flatMap((c) => Object.entries(c.messages).filter(([, m]) => slashed.test(m ?? '')).map(([k]) => `${c.code} ${k}`));
    expect(both).toEqual([]);
    expect(text(fr.messages['notice.kidSignedOut']!, { kid: 'Léo' }, 'fr')).toBe('Léo a fermé sa session Keepsake sur un appareil');
    expect(fr.messages['signOut.kidBody']).toMatch(/On prévient tes parents de ta déconnexion\.$/);
  });

  // slice 2.5 final review: "de" is French for before a first name; free text such as a link's label ("les voisins")
  // gives "de les voisins", so a label is quoted instead
  it('French puts "de" (the {…, de} filter) only before a first name', () => {
    for (const [k, m] of Object.entries(fr.messages)) {
      for (const [, param] of (m ?? '').matchAll(/\{([a-zA-Z]+), de\}/g)) expect(['name', 'kid'], `${k}: {${param}, de}`).toContain(param);
    }
    expect(text(fr.messages['links.readingSaved']!, { label: 'les voisins' }, 'fr')).toBe('Enregistré pour le lien «\u00a0les voisins\u00a0».');
  });

  // What a sighted reader sees: the words a screen reader alone hears (<sr>) left out, other tags kept as their words
  const visible = (m: string) => m.replace(/<sr>[\s\S]*?<\/sr>/g, '').replace(/<\/?[a-zA-Z]+>/g, '').trim();
  it('French starts with a capital where English does, in what a sighted reader sees, in the keys the sweep has done', () => {
    const lower = Object.entries(fr.messages)
      .filter(([k]) => NO_BREAK_FROM.some((p) => k.startsWith(p)))
      .filter(([k, m]) => {
        const source = visible(en.messages[k as keyof typeof en.messages] ?? en.messages[k.replace(/@kid$/, '') as keyof typeof en.messages]!);
        const shown = visible(m!);
        const a = source.charAt(0), b = shown.charAt(0);
        return /\p{Lu}/u.test(a) && /\p{Ll}/u.test(b);
      })
      .map(([k]) => k);
    expect(lower).toEqual([]);
    // the copy button after the tap: a capital to see, and a screen reader still hears what was copied
    expect(visible(fr.messages['calendar.copied']!)).toBe('Copié');
  });
});

// slice 2.6b: German says "du" to everyone, kids and adults alike, keeps a name plain ("die Liste von {name}"), and
// has every key English has, so a German page shows no English while the language is still beta in the picker
describe('German (slice 2.6b, docs/i18n.md)', () => {
  const visible = (m: string) => m.replace(/<sr>[\s\S]*?<\/sr>/g, '').replace(/<\/?[a-zA-Z]+>/g, '').trim();
  const de$ = (k: string, params = {}) => text((de.messages as Record<string, string>)[k]!, params, de.locale);

  it('has every key English has, kid variants included, and stays beta and out of READY until a native reader checks it', () => {
    const english = Object.keys(en.messages), german = new Set(Object.keys(de.messages));
    expect(english.filter((k) => !german.has(k))).toEqual([]);
    expect(de.beta).toBe(true);
    expect(READY).not.toContain('de');
  });

  // a capital "Sie" or "Ihr" is the formal "you" mid-sentence, and reads as it at a sentence's start too ("Sie führen
  // die Liste": they, or you?), so German writes neither, nor "Ihnen" or a capital "Euch"
  it('says "du", never the formal or ambiguous "Sie", "Ihnen", "Ihr" or "Euch"', () => {
    const formal = /(^|[^\p{L}])(Sie|Ihnen|Ihr|Ihre|Ihren|Ihrem|Ihrer|Ihres|Euch|Euer|Eure|Euren|Eurem|Eurer)([^\p{L}]|$)/u;
    expect(Object.entries(de.messages).filter(([, m]) => formal.test(m ?? '')).map(([k]) => k)).toEqual([]);
    expect(de$('shell.account', { name: 'Ada' })).toBe('Ada, dein Konto');
  });

  // a name placeholder is not inflected: a genitive "-s" glued to it would read "Maxs"; nor "er oder sie" for a person
  it('keeps a name plain, writes no gender for a person, and uses German quotation marks', () => {
    const glued = Object.entries(de.messages).filter(([, m]) => /\}(s|['’]s?)(?![\p{L}])/u.test(m ?? '')).map(([k]) => k);
    expect(glued).toEqual([]);
    const both = Object.entries(de.messages).filter(([, m]) => /\b(er oder sie|sie oder er|ihm oder ihr|ihr oder ihm|ihn oder sie)\b/iu.test(m ?? '')).map(([k]) => k);
    expect(both).toEqual([]);
    for (const [k, m] of Object.entries(de.messages)) {
      expect(m, k).not.toMatch(/[”«»]/);
      expect((m!.match(/„/g) ?? []).length, k).toBe((m!.match(/“/g) ?? []).length);
    }
    expect(de$('removed.backToast', { wish: 'Drachen', name: 'Ada' })).toBe('Drachen steht wieder auf der Liste von Ada.');
    expect(de$('wish.removeTitle', { wish: 'Drachen' })).toBe('„Drachen“ entfernen?');
  });

  it('starts with a capital where English does, in what a sighted reader sees', () => {
    // English heads its list with "You" ("You, Ada and Tom received"); German says "Für dich, Ada und Tom angekommen"
    const inside = new Set(['received.you']);
    const lower = Object.entries(de.messages).filter(([k, m]) => {
      // a festival's name in running text takes the article a sentence needs, "wenn der Muttertag ist" (review of 6.2b)
      if (inside.has(k) || k.startsWith('festivalIn.')) return false;
      const source = visible((en.messages as Record<string, string>)[k] ?? (en.messages as Record<string, string>)[k.replace(/@kid$/, '')]!);
      return /\p{Lu}/u.test(source.charAt(0)) && /\p{Ll}/u.test(visible(m!).charAt(0));
    }).map(([k]) => k);
    expect(lower).toEqual([]);
  });

  it('counts, orders and agrees as German does', () => {
    expect([0, 1, 2].map((n) => de$('person.count', { n }))).toEqual(['Noch\u00a0keine\u00a0Wünsche', '1\u00a0Wunsch', '2\u00a0Wünsche']);
    // the countdown reads "Weihnachten ist in" / "9 Tagen"
    expect(`${de$('next.isIn', { name: 'Weihnachten' })} ${de$('countdown.days', { n: 9 })}`).toBe('Weihnachten ist in 9 Tagen');
    // German ordinals are "25.": one category, no English "th"
    expect(de$('clock.alreadyThere', { day: 25, place: 'Reykjavík' })).toBe('In Reykjavík ist schon der 25.');
    expect(de$('days.the', { n: 16 })).toBe('16.');
    // the verb agrees with the reader at the end of a list of names ("Anne und du könnt"), and with one or several
    expect(de$('days.saysCan', { form: 'withMe', names: 'Anne und du' })).toBe('Anne und du könnt');
    expect([1, 3].map((n) => de$('days.can', { n }))).toEqual(['1 kann', '3 können']);
    // "this" agrees with the device's own gender, not a person's
    expect(['mac', 'iPhone', 'windows'].map((device) => de$('passkey.nameThis', { device }))).toEqual(['Dieser Mac', 'Dieses iPhone', 'Dieser Windows-PC']);
    expect(de$('passkey.nameOf', { name: 'Léo', device: 'androidPhone' })).toBe('Android-Handy von Léo');
  });

  // English's "it" for a wish has no gender; a German "er" after a person ("Léo sagt Ja, bevor er auf die Liste
  // kommt") reads as that person, so where a person stands nearer than the wish, German names the wish
  it('names the wish where an "er" would read as a person', () => {
    const named = ['suggest.about', 'suggest.aboutKid', 'suggest.aboutKidAnyone', 'toast.suggestedKidAnyone', 'suggested.foot', 'suggested.foot@kid', 'waiting.foot', 'wishForm.holdForMeHint'];
    for (const k of named) {
      const m = (de.messages as Record<string, string>)[k]!;
      expect(m, k).toContain('der Wunsch');
      expect(m, k).not.toMatch(/(^|[^\p{L}])er([^\p{L}]|$)/u);
    }
    expect(de$('suggest.about', { name: 'Léo' })).toBe('Ein Vorschlag: Léo sagt Ja oder Nein, bevor der Wunsch auf die Liste kommt.');
    // "his photo" after a kid's name reads as the kid's: the wish's photo comes along without a pronoun
    for (const k of ['photos.onYou', 'photos.onOthers'] as const) expect(de.messages[k], k).not.toMatch(/(^|[^\p{L}])sein(e|em|en|er|es)?([^\p{L}]|$)/u);
    expect(de$('photos.onYou', { kid: 'Léo' })).toBe('Du sagst weiterhin zu jedem Wunsch von Léo Ja, samt Foto.');
  });

  // "16." carries its own full stop: a sentence that ended on it would show "am 16.."
  it('never ends a sentence on a day that already ends in a full stop', () => {
    // every message days.tsx fills with `the(…)`, directly or through `next`, found in the source so a new one is checked too
    const source = readFileSync(new URL('../../../apps/web/src/days.tsx', import.meta.url), 'utf8');
    const keys = [...new Set([...source.matchAll(/t\('([\w.@]+)',\s*\{[^}]*\bday:\s*(?:the\(|next\b)/g)].map((m) => m[1]!))].sort();
    expect(keys).toEqual(['days.follow', 'days.nextYear', 'days.stays', 'days.theySee', 'days.youSee']);
    for (const cat of [en, fr, de, hi, ml] as Catalogue[]) {
      const tr = translator(cat, en, { kid: false });
      const day = tr.text('days.the', { n: 16 });
      for (const k of keys) for (const n of [1, 2]) {
        const s = tr.text(k, { day, n, names: n === 1 ? 'Anne' : 'Anne und Léo' });
        expect(s, `${cat.code} ${k}`).not.toMatch(/\.\s*\./);
      }
    }
    expect(de$('days.stays', { day: '16.' })).toBe('Der Geburtstag bleibt am 16.; wähl den Tag und die Uhrzeit, an dem ihr euch trefft, oder frag die Familie.');
    expect(de$('days.follow', { day: '16.' })).toBe('Der 16. gilt jetzt auch für Geschenke und Erinnerungen.');
    expect(de$('days.nextYear', { day: '16.' })).toBe('Nächstes Jahr ist wieder der 16. dran.');
  });

  // `{names}` from listOf() is one person or several, with no count beside it: the verb must not depend on it, and a
  // subject with "du" in it agrees with "du"
  it('agrees with a list of names whether it is one person or several', () => {
    for (const names of ['Ada', 'Ada und Tom']) {
      expect(de$('lists.what', { names })).toBe(`Die Wünsche von ${names}`);
      expect(de$('lists.seeWhat', { names })).toBe(`Die Wünsche von ${names} ansehen`);
      expect(de$('parents.footNoneKeeper', { others: 'some', names, kid: 'Léo' }))
        .toBe(`Bis Eltern gewählt sind, führst du mit ${names} die Liste von Léo und sagst Ja zu den Wünschen, die andere vorschlagen.`);
    }
  });

  // the privacy promise reads one way only: "die Person" is the one who never sees your name, not what the family never sees
  it('says plainly that the person a gift is for never sees the giver\'s name', () => {
    expect(de.messages['guest.nameAbout']).toMatch(/^Die Familie sieht ihn bei dem, was du besorgen willst; die Person, für die es ist, sieht ihn nie\. /);
  });

  it('says "am" before a date, and quotes the button it tells you to press', () => {
    expect(de$('links.made', { day: '7. Jan.' })).toBe('erstellt am 7. Jan.');
    const button = `„${de.messages['household.resetYes']}“`;
    for (const k of ['household.resetApproved', 'household.resetAsked'] as const) expect(de.messages[k], k).toContain(`auf ${button}`);
    // the page's title says what its heading says ("Für dich angekommen")
    expect(de.messages['wishes.received']).toBe('Angekommen');
  });
});

// WCAG 2.5.3 Label in Name: a button whose accessible name is longer than what it shows starts with the words shown,
// so "click Change" reaches it by voice and a screen reader hears the shown word first
describe('a button\'s longer name starts with the words it shows', () => {
  const pairs = [
    ['parents.change', 'parents.changeLabel'], ['parents.choose', 'parents.chooseLabel'],
    ['person.circlesChange', 'person.circlesChangeLabel'],
    ['notice.undoChange', 'notice.undoChangeLabel'], ['notice.undoChange', 'notice.undoProfileLabel'],
    ['notice.fine', 'notice.fineChangeLabel'], ['notice.fine', 'notice.fineProfileLabel'],
  ] as const;
  it.each([en, fr, de, hi, ml])('in $code', (cat) => {
    const tr = translator(cat, en, { kid: false });
    for (const [shown, name] of pairs) {
      const label = tr.text(name, { kid: 'Ada', name: 'Ada', wish: 'A red kite' }), words = tr.text(shown);
      expect(label.toLowerCase().startsWith(words.toLowerCase()), `${cat.code}: "${label}" starts with "${words}"`).toBe(true);
    }
  });
});

// slice 2.6c: Hindi and Malayalam have every one of English's messages, and stay beta until a native reader has read
// them on the screens (ADR 0015). The register is docs/i18n.md's: Hindi says आप to a grown-up and तुम to a kid,
// Malayalam നിങ്ങൾ and നീ
describe('Hindi and Malayalam (slice 2.6c)', () => {
  const base = (k: string) => k.replace(/@kid$/, '');
  const messages = (c: Catalogue) => c.messages as Readonly<Record<string, string | undefined>>;

  it('have every English key, English\'s kid variants too, and are still beta, so no browser picks them', () => {
    for (const c of [hi, ml]) {
      expect(Object.keys(en.messages).filter((k) => messages(c)[k] === undefined), c.code).toEqual([]);
      expect(Object.keys(c.messages).filter((k) => en.messages[base(k) as keyof typeof en.messages] === undefined), c.code).toEqual([]);
      expect(c.beta, c.code).toBe(true);
      expect([...READY], c.code).not.toContain(c.code);
    }
  });

  // "अपने-आप" (by itself) is not आप
  const hiFormal = /(^|[^\p{L}\p{M}-])आप(का|के|की|को|ने|से|में)?([^\p{L}\p{M}]|$)/u;
  const mlFormal = /നിങ്ങ/u;
  it('kid variants never say आप (Hindi) or നിങ്ങൾ (Malayalam)', () => {
    expect(Object.entries(hi.messages).filter(([k, m]) => k.endsWith('@kid') && hiFormal.test(m ?? '')).map(([k]) => k)).toEqual([]);
    expect(Object.entries(ml.messages).filter(([k, m]) => k.endsWith('@kid') && mlFormal.test(m ?? '')).map(([k]) => k)).toEqual([]);
  });

  // French's kid variants mark the messages that speak to the reader; where Hindi or Malayalam says आप or നിങ്ങൾ in
  // one of them, a kid gets their own
  it('a message French gives a kid variant has one in Hindi and Malayalam whenever the grown-up\'s wording says आप or നിങ്ങൾ', () => {
    const frKid = Object.keys(fr.messages).filter((k) => k.endsWith('@kid')).map(base);
    for (const [c, formal] of [[hi, hiFormal], [ml, mlFormal]] as const) {
      const missing = frKid.filter((k) => formal.test(messages(c)[k] ?? '') && messages(c)[`${k}@kid`] === undefined);
      expect(missing, c.code).toEqual([]);
    }
  });

  // WCAG 2.5.3 Label in Name, the pairs beyond those every language is checked on above
  it('a button\'s longer name starts with the words it shows, in the other buttons too', () => {
    const pairs = [['removed.putBack', 'removed.putBackLabel'], ['removed.putBack', 'removed.putBackLabelSelf'], ['saidNo.bringBack', 'saidNo.bringBackLabel'],
      ['notice.fine', 'notice.fineLabel'], ['notice.fine', 'notice.fineDeclinedLabel'], ['plus.wish', 'plus.wishFor'], ['plus.suggest', 'plus.suggestFor']] as const;
    for (const c of [hi, ml]) {
      const tr = translator(c, en, { kid: false });
      for (const [short, long] of pairs) {
        const label = tr.text(long, { wish: 'A red kite', name: 'Ada', kid: 'Léo' }), words = tr.text(short);
        expect(label.startsWith(words), `${c.code}: "${label}" starts with "${words}"`).toBe(true);
      }
    }
  });

  it('render in their own words, names kept as written', () => {
    expect(text(hi.messages['wishes.count']!, { n: 1 }, hi.locale)).toBe(': 1 इच्छा');
    expect(text(hi.messages['wishes.count']!, { n: 3 }, hi.locale)).toBe(': 3 इच्छाएँ');
    expect(text(ml.messages['wishes.count']!, { n: 3 }, ml.locale)).toBe(': 3 ആഗ്രഹങ്ങൾ');
    expect(text(hi.messages['lists.whatYouAnd@kid']!, { names: 'Léo' }, hi.locale)).toBe('तुम्हें और Léo को क्या चाहिए');
    expect(text(ml.messages['lists.whatYouAnd@kid']!, { names: 'Léo' }, ml.locale)).toBe('നീയും Léo എന്നിവരും ആഗ്രഹിക്കുന്നവ');
    expect(text(hi.messages['notice.kidSignedOut']!, { kid: 'Ada' }, hi.locale)).toBe('Ada ने एक डिवाइस पर Keepsake से साइन आउट किया');
    expect(text(ml.messages['coming.in']!, { what: 'turns', age: 7, when: 'നാളെ', name: 'Ada' }, ml.locale)).toBe('നാളെ 7 വയസ്സ് തികയും');
    expect(text(hi.messages['coming.in']!, { what: 'turns', age: 1, when: 'कल', name: 'Ada' }, hi.locale)).toBe('कल 1 साल पूरा');
  });

  // A Hindi verb and its "का/के" agree with a count where English's words don't change: "1 साल पूरा हो रहा है", not
  // "1 साल पूरे हो रहे हैं". A kid turning 1 is a real birthday
  it('Hindi agrees with a count of one where English shows a bare number', () => {
    const hi$ = (key: keyof typeof hi.messages, args: Record<string, string | number>) => text(hi.messages[key]!, args, hi.locale);
    expect(Object.entries(hi.messages).filter(([, m]) => /\{age\}/.test(m ?? '')).map(([k]) => k)).toEqual([]);
    expect(hi$('birthday.nameTurns', { name: 'Ada', age: 1 })).toBe('Ada का 1 साल पूरा हो रहा है');
    expect(hi$('birthday.nameTurns', { name: 'Ada', age: 7 })).toBe('Ada के 7 साल पूरे हो रहे हैं');
    expect(hi$('birthday.youTurn', { age: 1 })).toBe('आपका 1 साल पूरा हो रहा है');
    expect(hi$('birthday.youTurn@kid', { age: 1 })).toBe('तुम्हारा 1 साल पूरा हो रहा है');
    expect(hi$('birthday.turns', { age: 1 })).toBe('1 साल पूरा हो रहा है');
    expect(hi$('birthday.todayTurns', { age: 1 })).toBe('आज आपका 1 साल पूरा हो रहा है');
    expect(hi$('birthday.todayTurns@kid', { age: 40 })).toBe('आज तुम्हारे 40 साल पूरे हो रहे हैं');
    expect(hi$('birthday.thenName', { name: 'Ada', age: 1 })).toBe('Ada का 1');
    expect(hi$('birthday.thenYou', { age: 1 })).toBe('आपका 1');
    expect(hi$('birthday.thenYou@kid', { age: 9 })).toBe('तुम्हारे 9');
    expect(hi$('days.turns', { weekday: 'सोमवार', age: 1 })).toBe('सोमवार, 1 साल पूरा');
    expect(hi$('wishes.wrapped', { n: 1 })).toBe('1 अभी बंद है');
    expect(hi$('wishes.wrapped', { n: 2 })).toBe('2 अभी बंद हैं');
    expect(hi$('import.bought', { n: 1 })).toBe('1 पहले से ख़रीदी गई');
    expect(hi$('import.bought', { n: 4 })).toBe('4 पहले से ख़रीदी गईं');
    expect(hi$('wish.groupGivers', { n: 1 })).toBe('साझा उपहार · 1 व्यक्ति का योगदान');
    expect(hi$('wish.groupGivers', { n: 3 })).toBe('साझा उपहार · 3 लोगों का योगदान');
  });

  // "ആരോ" alone is "someone": the arrow keys are "അമ്പടയാള കീകൾ", so a screen reader doesn't say "someone, use the keys"
  it('Malayalam names the arrow keys on a wish\'s handle', () => {
    expect(text(ml.messages['wish.grip']!, { wish: 'A red kite' }, ml.locale)).toContain('അമ്പടയാള കീകൾ');
    expect(ml.messages['wish.grip']).not.toContain('ആരോ');
  });
});
