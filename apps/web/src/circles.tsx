// Circles on screen (slice 4.2, ADR 0018, Model R): you see someone when you share a circle with them. Family
// settings › Circles lists them, offers once to make a home for the people who live with the admin, and says who is in
// no circle; a sheet makes or changes one (its name, a home or another circle, a home's place and "Where parcels go",
// who is in it, who keeps it, whether new people join it). A circle's stewards set who is in it from Family. An admin
// reads "In: Home, Relatives abroad · Change" on a person's page. A giver reads where parcels for someone go on their
// page, with Copy: the server sends a note only to the grown-ups who may read it (`Household.parcels`), never to a kid,
// a guest or anyone signed out, so nothing here decides who reads it. An admin reads "What {name} sees" on a person's
// page (slice 4.4): whom they see, and where and how they read Keepsake, in words.
import { useEffect, useId, useState } from 'react';
import { api, message, type Circle, type CircleKind, type Household, type Parcel, type Person } from './api';
import { LANGUAGE_NAMES } from '@keepsake/i18n';
import { useHousehold } from './household';
import { listOf, zoneName } from './format';
import { rich, t } from './i18n';
import { Icon } from './icons';
import { toast } from './toast';
import { AddRow, Check, Field, Group, Notice, Sheet, Switch, useBusy, useConfirm } from './ui';

/** The circles the reader reads (every one for an admin), as the household lists them: homes first. */
export const circlesOf = (h: Pick<Household, 'circles'>): Circle[] => h.circles ?? [];

/**
 * The people in no circle, for an admin (who reads every circle, so `Person.circles` is whole): they see only
 * themselves (and a celebration's co-celebrants) until they are placed. Admins see everyone anyway, so they are left
 * out; so is everyone when the answer lists no circles at all (a shell older than circles).
 */
export function unplaced(h: Pick<Household, 'people' | 'circles'>): Person[] {
  if (!h.circles) return [];
  return h.people.filter((p) => p.role !== 'admin' && Array.isArray(p.circles) && p.circles.length === 0);
}

/** "Home, Relatives abroad": a person's circles by name, in the household's order (homes first). */
export function circleNames(ids: readonly string[], h: Pick<Household, 'circles'>): string {
  return listOf(circlesOf(h).filter((c) => ids.includes(c.id)).map((c) => c.name));
}

/**
 * The circles the reader is in, for the chip row on Family (ADR 0018: shown when they are in two or more). Those of
 * the household's list that hold the reader, in its order.
 */
export function myCircles(h: Pick<Household, 'me' | 'circles'>): Circle[] {
  return circlesOf(h).filter((c) => c.members.some((m) => m.personId === h.me.id));
}

/**
 * Where parcels for someone go, when the reader may read it: the home's entry in `Household.parcels` that holds them.
 * Named by its place and people, never by looking its id up in the circles (the reader may not read the home itself).
 */
export function parcelFor(personId: string, h: Pick<Household, 'parcels'>): Parcel | undefined {
  return (h.parcels ?? []).find((x) => x.people.includes(personId));
}

/**
 * The people of `ids` who live in a home other than `circleId`, among the circles the reader reads (an admin reads them
 * all): a home takes nobody who lives in another, so the sheet says so before it sends anything, and a save never
 * stops halfway (the server holds to the same rule, `circle_one_home`).
 */
export function inAnotherHome(ids: readonly string[], circleId: string | null, h: Pick<Household, 'people' | 'circles'>): Person[] {
  const elsewhere = new Set(circlesOf(h).filter((c) => c.kind === 'home' && c.id !== circleId).flatMap((c) => c.members.map((m) => m.personId)));
  return h.people.filter((p) => ids.includes(p.id) && elsewhere.has(p.id));
}

/**
 * Whom someone keeps among the people the reader sees: in no circle, they still see them (`sees`: you keep them).
 * `kept` when one of them is a grown-up without an account (slice 4.5: "the people whose lists they keep"), `yes`
 * when they are all kids ("the kids they look after"), `no` when they keep nobody.
 */
export const keepsWhom = (personId: string, h: Pick<Household, 'people'>): 'yes' | 'kept' | 'no' => {
  const kept = h.people.filter((k) => (k.role === 'kid' || k.kept) && k.managers.includes(personId));
  return kept.some((k) => k.role !== 'kid') ? 'kept' : kept.length ? 'yes' : 'no';
};

/** Of several people's `keepsWhom`, what one sentence about them all says: the people they keep, if any keeps a grown-up. */
const keepsAny = (all: ('yes' | 'kept' | 'no')[]): 'yes' | 'kept' | 'no' => (all.includes('kept') ? 'kept' : all.includes('yes') ? 'yes' : 'no');

/** The line under a circle's name: what kind, where, how many, whether new people join, who keeps it. */
export function circleLine(c: Circle, h: Pick<Household, 'me' | 'people'>): string {
  const stewards = c.members.filter((m) => m.steward).map((m) => (m.personId === h.me.id ? t('parents.you') : h.people.find((p) => p.id === m.personId)?.name ?? t('person.someone')));
  return [
    t(c.kind === 'home' ? 'circles.kindHome' : 'circles.kindKin'),
    c.kind === 'home' && c.place ? c.place : null,
    t('circles.people', { n: c.members.length }),
    c.autoJoin ? t('circles.joins') : null,
    stewards.length ? t('circles.keptBy', { names: listOf(stewards) }) : null,
  ].filter(Boolean).join(' · ');
}

/** What the sheet starts from: a circle to change, or a new one (the first-run home comes filled in). */
export interface CircleDraft { name: string; kind: CircleKind; place: string; note: string; autoJoin: boolean; members: { personId: string; steward: boolean }[] }

/** The first-run home (slice 4.2): the admin and the kids they are a parent of, where the household's clock says it is. */
export function homeDraft(h: Pick<Household, 'me' | 'people' | 'placeName'>): CircleDraft {
  const kids = h.people.filter((p) => p.role === 'kid' && p.managers.includes(h.me.id)).map((p) => p.id);
  return { name: t('circles.homeName'), kind: 'home', place: h.placeName ?? '', note: '', autoJoin: false, members: [h.me.id, ...kids].map((personId) => ({ personId, steward: false })) };
}

const draftOf = (c: Circle, h: Pick<Household, 'parcels'>): CircleDraft => ({
  name: c.name, kind: c.kind, place: c.place ?? '', note: (h.parcels ?? []).find((x) => x.circle === c.id)?.note ?? '', autoJoin: c.autoJoin,
  members: c.members.map((m) => ({ ...m })),
});

/**
 * Whether the reader shares a circle with someone of a home: then the household's `parcels` holds its note when it
 * has one, and an empty box means no note. Otherwise the note, if any, is not theirs to read (being an admin is not
 * enough) and the box says so.
 */
function readsNoteOf(c: Circle, h: Pick<Household, 'me' | 'circles'>): boolean {
  const mine = myCircles(h);
  const together = new Set(mine.flatMap((x) => x.members.map((m) => m.personId)));
  return c.members.some((m) => together.has(m.personId));
}

/**
 * The sheet that makes or changes a circle. An admin sets everything; a steward who is no admin (`canChange` false)
 * sets only who is in it, among the people they see, and its stewards stay as they are (the server holds to both).
 */
export function CircleSheet({ open, circle, start, onClose }: { open: boolean; circle: Circle | null; start?: CircleDraft; onClose: () => void }) {
  const { household, me, reload } = useHousehold();
  const id = useId();
  const ask = useConfirm();
  const [busy, guard] = useBusy();
  const blank: CircleDraft = { name: '', kind: 'kin', place: '', note: '', autoJoin: false, members: [] };
  const initial = () => (circle ? draftOf(circle, household) : start ?? blank);
  const [d, setD] = useState<CircleDraft>(initial);
  const [error, setError] = useState<string | null>(null);
  // a new start each time it opens, for whichever circle
  useEffect(() => { if (open) { setD(initial()); setError(null); } }, [open, circle?.id]);
  const admin = circle ? circle.canChange : me.role === 'admin';
  const home = d.kind === 'home';
  const hiddenNote = Boolean(circle && circle.kind === 'home' && !readsNoteOf(circle, household));
  const has = (pid: string) => d.members.some((m) => m.personId === pid);
  const tick = (pid: string, on: boolean) => setD((x) => ({ ...x, members: on ? [...x.members, { personId: pid, steward: false }] : x.members.filter((m) => m.personId !== pid) }));
  const steward = (pid: string, on: boolean) => setD((x) => ({ ...x, members: x.members.map((m) => (m.personId === pid ? { ...m, steward: on } : m)) }));
  const nameOf = (p: Person) => (p.id === me.id ? t('settings.you', { name: p.name }) : p.name);
  const grownUps = household.people.filter((p) => p.role !== 'kid' && has(p.id));
  // a steward who is no admin leaves the stewards as they are, so they stay in it too (the server refuses otherwise)
  const fixed = (pid: string) => !admin && Boolean(circle?.members.some((m) => m.personId === pid && m.steward));
  // a home made a circle keeps no place and no note (the server drops both): said before it is saved
  const drops = Boolean(circle && circle.kind === 'home' && !home && (circle.place || hiddenNote || draftOf(circle, household).note));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guard.start()) return;
    setError(null);
    const name = d.name.trim();
    const members = d.members.map((m) => ({ personId: m.personId, steward: m.steward }));
    const sorted = (ms: readonly { personId: string; steward: boolean }[]) => JSON.stringify([...ms].sort((a, b) => a.personId.localeCompare(b.personId)));
    const was = circle ? draftOf(circle, household) : null;
    const changed = !was || sorted(members) !== sorted(was.members);
    try {
      // a home takes nobody who lives in another: said here, before anything is sent, so nothing is half saved
      const elsewhere = home && (changed || circle?.kind !== 'home') ? inAnotherHome(members.map((m) => m.personId), circle?.id ?? null, household) : [];
      if (elsewhere.length) { setError(t('circles.inAnotherHome', { n: elsewhere.length, names: listOf(elsewhere.map((p) => p.name)) })); return; }
      if (!circle) {
        const made = await api<Circle>('/circles', { method: 'POST', body: { name, kind: d.kind, autoJoin: d.autoJoin, place: home ? d.place.trim() || null : null, parcelNote: home ? d.note.trim() || null : null } });
        // its people refused (someone placed in another home meanwhile): the empty circle goes again, so Save once more
        // makes one circle, not a second
        if (members.length) {
          try { await api('/circles/' + made.id + '/members', { method: 'PUT', body: { members } }); }
          catch (err) { await api('/circles/' + made.id, { method: 'DELETE' }).catch(() => undefined); throw err; }
        }
      } else if (was) {
        const patch: Record<string, unknown> = {};
        if (admin) {
          if (name !== was.name) patch.name = name;
          if (d.kind !== was.kind) patch.kind = d.kind;
          if (d.autoJoin !== was.autoJoin) patch.autoJoin = d.autoJoin;
          if (home && d.place.trim() !== was.place) patch.place = d.place.trim() || null;
          // a note the reader may not read is sent only when they typed one: left empty, it stays as it is
          if (home && (hiddenNote ? d.note.trim() !== '' : d.note.trim() !== was.note)) patch.parcelNote = d.note.trim() || null;
        }
        const patchIt = async () => { if (Object.keys(patch).length) await api('/circles/' + circle.id, { method: 'PATCH', body: patch }); };
        const setIt = async () => { if (changed) await api('/circles/' + circle.id + '/members', { method: 'PUT', body: { members } }); };
        // A circle made kin first, then its people (who may be in another home); one made a home after its people are
        // set, so whoever lives elsewhere can be taken out in the same save. Its people go back as they were when the
        // change after them is refused, so a save is whole or not at all.
        if (patch.kind === 'kin') { await patchIt(); await setIt(); } else {
          await setIt();
          try { await patchIt(); } catch (err) {
            if (changed) await api('/circles/' + circle.id + '/members', { method: 'PUT', body: { members: was.members } }).catch(() => undefined);
            throw err;
          }
        }
      }
      await reload();
      toast({ text: t('toast.saved') });
      onClose();
    } catch (err) {
      setError(message(err));
      await reload().catch(() => undefined);
    } finally { guard.end(); }
  };

  const remove = async () => {
    if (!circle) return;
    if (!(await ask({ title: t('circles.removeTitle', { name: circle.name }), body: t('circles.removeBody', { home: circle.kind === 'home' ? 'yes' : 'no' }), confirm: t('circles.removeYes'), dismiss: t('circles.removeNo'), destructive: true }))) return;
    try {
      await api('/circles/' + circle.id, { method: 'DELETE' });
      await reload();
      toast({ text: t('toast.circleRemoved', { name: circle.name }) });
      onClose();
    } catch (err) { setError(message(err)); }
  };

  return (
    <Sheet title={circle ? t('circles.editTitle', { name: circle.name }) : t('circles.newTitle')} open={open} onClose={onClose}>
      <form onSubmit={(e) => void save(e)} noValidate className="ks-circle-form">
        {admin && <>
          <Field label={t('circles.name')} id={`${id}-name`} hint={t('circles.nameHint')}>
            <input className="input" id={`${id}-name`} value={d.name} maxLength={60} autoComplete="off" required aria-describedby={`${id}-name-hint`} onChange={(e) => setD({ ...d, name: e.target.value })} />
          </Field>
          <fieldset className="ks-choices">
            <legend>{t('circles.kind')}</legend>
            <label className="ks-choice">
              <input type="radio" name={`${id}-kind`} checked={home} onChange={() => setD({ ...d, kind: 'home' })} />
              <span><b>{t('circles.kindHome')}</b><span>{t('circles.kindHomeSub')}</span></span>
            </label>
            <label className="ks-choice">
              <input type="radio" name={`${id}-kind`} checked={!home} onChange={() => setD({ ...d, kind: 'kin' })} />
              <span><b>{t('circles.kindKin')}</b><span>{t('circles.kindKinSub')}</span></span>
            </label>
          </fieldset>
          {drops && <Notice>{t('circles.kinDrops')}</Notice>}
          {home && <>
            <Field label={t('circles.place')} id={`${id}-place`} hint={t('circles.placeHint')}>
              <input className="input" id={`${id}-place`} value={d.place} maxLength={60} autoComplete="off" aria-describedby={`${id}-place-hint`} onChange={(e) => setD({ ...d, place: e.target.value })} />
            </Field>
            <Field label={t('circles.parcels')} id={`${id}-note`} hint={hiddenNote ? `${t('circles.parcelsHint')} ${t('circles.parcelsHidden')}` : t('circles.parcelsHint')}>
              <textarea className="textarea" id={`${id}-note`} rows={3} value={d.note} maxLength={300} aria-describedby={`${id}-note-hint`} onChange={(e) => setD({ ...d, note: e.target.value })} />
            </Field>
          </>}
          <Switch label={t('circles.autoJoin')} hint={t('circles.autoJoinHint')} checked={d.autoJoin} onChange={(v) => setD({ ...d, autoJoin: v })} />
        </>}
        <fieldset className="ks-checks ks-circle-people" aria-describedby={`${id}-who-hint`}>
          <legend className="field-label">{t('circles.who')}</legend>
          <p className="hint" id={`${id}-who-hint`}>{t('circles.whoHint')}{household.people.some((p) => fixed(p.id)) ? ` ${t('circles.stewardsStay')}` : ''}</p>
          <span className="ks-checks-row">
            {household.people.map((p) => <Check key={p.id} label={nameOf(p)} checked={has(p.id)} disabled={fixed(p.id)} onChange={(on) => tick(p.id, on)} />)}
          </span>
        </fieldset>
        {admin && grownUps.length > 0 && (
          <fieldset className="ks-checks ks-circle-people" aria-describedby={`${id}-keep-hint`}>
            <legend className="field-label">{t('circles.stewards')}</legend>
            <p className="hint" id={`${id}-keep-hint`}>{t('circles.stewardsHint')}</p>
            <span className="ks-checks-row">
              {grownUps.map((p) => <Check key={p.id} label={nameOf(p)} checked={d.members.find((m) => m.personId === p.id)?.steward ?? false} onChange={(on) => steward(p.id, on)} />)}
            </span>
          </fieldset>
        )}
        {error && <Notice kind="error">{error}</Notice>}
        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy || (admin && !d.name.trim())}>{t(circle ? 'circles.save' : 'circles.add')}</button>
        {circle?.canChange && <button type="button" className="btn btn-destructive btn-block ks-circle-remove" onClick={() => void remove()}>{t('circles.remove')}</button>}
      </form>
    </Sheet>
  );
}

/** Whether this admin put the first-run home off on this device ("Not now"): one key per person, so another admin of
 * this or another family on the same device is still offered it. */
const offerKey = (personId: string) => `keepsake.homeOffer.${personId}`;
const offerPutOff = (personId: string) => { try { return localStorage.getItem(offerKey(personId)) === 'later'; } catch { return false; } };

/**
 * Family settings › Circles (slice 4.2): one row per circle, opening its sheet; "New circle"; the people in no circle;
 * and, while there is no home and the admin has not put it off on this device, the first-run offer to make one for the
 * people who live with them. Making a home changes nobody's view while everyone shares the circle the migration made.
 */
export function CirclesSection() {
  const { household } = useHousehold();
  const [editing, setEditing] = useState<{ circle: Circle | null; start?: CircleDraft } | null>(null);
  const [later, setLater] = useState(() => offerPutOff(household.me.id));
  const circles = circlesOf(household);
  const offer = !later && !circles.some((c) => c.kind === 'home');
  const alone = unplaced(household);
  const putOff = () => { try { localStorage.setItem(offerKey(household.me.id), 'later'); } catch { /* private mode: until the page closes */ } setLater(true); };
  return (
    <>
      {offer && (
        // a plain notice: it holds buttons, and is there from the start, so no live region
        <div className="notice notice-info ks-home-offer">
          <Icon name="info" />
          <div className="notice-body">
            <b>{t('circles.offerTitle')}</b>
            <p>{t('circles.offerBody')}</p>
            <span className="ks-row-buttons">
              <button type="button" className="btn btn-sm btn-primary" onClick={() => setEditing({ circle: null, start: homeDraft(household) })}>{t('circles.offerYes')}</button>
              <button type="button" className="btn btn-sm" onClick={putOff}>{t('circles.offerNo')}</button>
            </span>
          </div>
        </div>
      )}
      <ul className="group glass ks-circles">
        {circles.map((c) => (
          <li key={c.id} data-circle={c.id}>
            <button type="button" className="row row-link" onClick={() => setEditing({ circle: c })}>
              <span className="row-main"><span className="row-title">{c.name}</span><span className="row-sub wrap">{circleLine(c, household)}</span></span>
              <Icon name="chevronRight" className="icon row-chev" />
            </button>
          </li>
        ))}
        <AddRow label={t('circles.new')} onClick={() => setEditing({ circle: null })} />
      </ul>
      {alone.length > 0 && <p className="group-foot ks-unplaced">{t('circles.unplaced', { n: alone.length, names: listOf(alone.map((p) => p.name)), kids: keepsAny(alone.map((p) => keepsWhom(p.id, household))) })}</p>}
      <CircleSheet open={editing !== null} circle={editing?.circle ?? null} start={editing?.start} onClose={() => setEditing(null)} />
    </>
  );
}

/**
 * On Family, for a steward who is no admin: a row per circle they keep, opening its sheet with who is in it (slice
 * 4.2). Admins shape circles in Family settings instead.
 */
export function KeptCircles() {
  const { household, me } = useHousehold();
  const [open, setOpen] = useState<Circle | null>(null);
  if (me.role === 'admin') return null;
  const kept = circlesOf(household).filter((c) => c.canSetMembers && !c.canChange);
  if (!kept.length) return null;
  return (
    <>
      {kept.map((c) => (
        <li key={c.id}><button type="button" className="row row-link" onClick={() => setOpen(c)}>
          <span className="row-main"><span className="row-title">{t('family.keepCircle', { name: c.name })}</span><span className="row-sub wrap">{t('family.keepCircleSub', { n: c.members.length })}</span></span>
          <Icon name="chevronRight" className="icon row-chev" />
        </button></li>
      ))}
      <CircleSheet open={open !== null} circle={open} onClose={() => setOpen(null)} />
    </>
  );
}

/**
 * "In: Home, Relatives abroad · Change" on a person's page, for admins (slice 4.2): their circles by name, or that they
 * are in none, and a sheet with a tick per circle. Each tick sets that circle's people at once (its stewards kept), so
 * a refusal (a second home) names the one circle it is about.
 */
export function PersonCircles({ person }: { person: Person }) {
  const { household, reload } = useHousehold();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, guard] = useBusy();
  const circles = circlesOf(household);
  // the household's copy, which a change reloads (the page's own answer is read again only with the page)
  const ids = (household.people.find((x) => x.id === person.id) ?? person).circles ?? [];
  const set = async (c: Circle, on: boolean) => {
    if (!guard.start()) return;
    setError(null);
    const members = on ? [...c.members, { personId: person.id, steward: false }] : c.members.filter((m) => m.personId !== person.id);
    try { await api('/circles/' + c.id + '/members', { method: 'PUT', body: { members } }); await reload(); toast({ text: t('toast.saved') }); } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  const label = ids.length ? t('person.inCircles', { names: circleNames(ids, household) }) : t('person.inNoCircle');
  return (
    <>
      <Group title={t('person.circles')} footer={t('person.circlesFoot')}
        head={<button type="button" className="btn btn-plain" aria-label={t('person.circlesChangeLabel', { name: person.name })} onClick={() => setOpen(true)}>{t('person.circlesChange')}</button>}>
        <li className="row"><span className="row-main"><span className="row-label wrap">{label}</span></span></li>
      </Group>
      <Sheet title={t('person.circlesTitle', { name: person.name })} open={open} onClose={() => { setOpen(false); setError(null); }}>
        <fieldset className="ks-checks ks-circle-people">
          <legend className="sr-only">{t('person.circlesTitle', { name: person.name })}</legend>
          {circles.map((c) => <Check key={c.id} label={c.kind === 'home' ? t('person.circleHome', { name: c.name }) : c.name} checked={ids.includes(c.id)} disabled={busy} onChange={(on) => void set(c, on)} />)}
        </fieldset>
        {!circles.length && <p className="hint">{t('person.noCircles')}</p>}
        <p className="hint">{t('person.circlesFoot')}</p>
        {error && <Notice kind="error">{error}</Notice>}
      </Sheet>
    </>
  );
}

/**
 * Where parcels for someone go (slice 4.2, ADR 0018; Q10), on their page for a grown-up the server sends the note to:
 * the home's note, its place, and Copy. Until slice 4.9 gathers "More for givers", it sits with what else a giver does.
 * No customs line.
 */
export function ParcelGroup({ person }: { person: Pick<Person, 'id' | 'name'> }) {
  const { household, me } = useHousehold();
  const [copied, setCopied] = useState(false);
  const parcel = me.role === 'kid' ? undefined : parcelFor(person.id, household);
  if (!parcel) return null;
  const canCopy = typeof navigator !== 'undefined' && 'clipboard' in navigator;
  return (
    <Group title={t('parcels.title')} footer={t('parcels.foot', { name: person.name })}>
      <li className="row ks-parcel">
        <span className="row-main">
          {parcel.place && <span className="row-sub">{parcel.place}</span>}
          {/* the lines as they were typed (`white-space: pre-line`): an address keeps its line breaks and blank lines */}
          <span className="row-label ks-parcel-note">{parcel.note}</span>
        </span>
        {canCopy && (
          <span className="row-trail">
            <button type="button" className={`btn btn-sm ks-copy${copied ? ' is-copied' : ''}`} onClick={() => void navigator.clipboard.writeText(parcel.note).then(() => setCopied(true), () => undefined)}>
              <Icon name={copied ? 'check' : 'copy'} />{rich(copied ? 'made.copied' : 'made.copy', {}, { sr: (c) => <span key="sr" className="sr-only">{c}</span> })}
            </button>
          </span>
        )}
      </li>
    </Group>
  );
}

/**
 * Whom someone sees (ADR 0018 `sees`), from an admin's household, which holds every circle whole: everyone, for an
 * admin; otherwise whoever shares a circle with them and the people they keep (a kid they are a parent of, a grown-up
 * without an account whose list they keep, slice 4.5; a kid keeps no one). The people of a celebration they share and nothing else are left out: that grant is narrower (one
 * celebration's wishes, near its day) and is said in words beside it.
 */
export function seenByPerson(p: Pick<Person, 'id' | 'role'>, h: Pick<Household, 'people' | 'circles'>): Person[] | 'everyone' {
  if (p.role === 'admin') return 'everyone';
  const together = new Set(circlesOf(h).filter((c) => c.members.some((m) => m.personId === p.id)).flatMap((c) => c.members.map((m) => m.personId)));
  const keeps = (x: Person) => p.role !== 'kid' && (x.role === 'kid' || x.kept) && x.managers.includes(p.id);
  return h.people.filter((x) => x.id !== p.id && (together.has(x.id) || keeps(x)));
}

/**
 * "What {name} sees" on someone's page, for an admin (slice 4.4; persona review 3.9: no preview of what a relative
 * sees): whom they see, where they live, and the language, time zone and currency they read Keepsake in, which only
 * admins and their keepers are sent. In words, not a live view as them: nothing here is their screen.
 */
export function WhatTheySee({ person }: { person: Person }) {
  const { household } = useHousehold();
  // the household's copy of them, which a change of circles or parents reloads (the page's own answer waits for the page)
  const p = household.people.find((x) => x.id === person.id) ?? person;
  const seen = household.circles ? seenByPerson(p, household) : null;
  // a language's own name carries its language, so a screen reader says it as written (slice 4.4 review)
  const value = (v: string, lang?: string) => <span className="row-value" style={{ whiteSpace: 'normal' }} lang={lang}>{v}</span>;
  const row = (key: string, label: string, v: string, lang?: string) => <li key={key} className="row"><span className="row-main"><span className="row-label">{label}</span></span>{value(v, lang)}</li>;
  const language = p.language === undefined ? null : p.language ? LANGUAGE_NAMES[p.language] : t('sees.languageUnset');
  const zone = p.timeZone === undefined ? null : p.timeZone ? zoneName(p.timeZone) : t('sees.family', { what: zoneName(household.timeZone) });
  const currency = p.currency === undefined ? null : p.currency ?? (household.currency ? t('sees.family', { what: household.currency }) : t('sees.currencyUnset'));
  return (
    <Group title={t('sees.title', { name: p.name })} footer={t('sees.foot', { name: p.name })}>
      {seen !== null && (
        <li className="row ks-sees">
          <span className="row-main">
            <span className="row-label">{t('sees.who')}</span>
            <span className="row-sub wrap">{seen === 'everyone' ? t('sees.everyone') : t('sees.people', { n: seen.length, names: listOf(seen.map((x) => x.name)) })}</span>
          </span>
        </li>
      )}
      {p.livesIn && row('lives', t('sees.livesIn'), p.livesIn)}
      {language !== null && row('language', t('sees.language'), language, p.language || undefined)}
      {zone !== null && row('zone', t('sees.zone'), zone)}
      {currency !== null && row('currency', t('sees.currency'), currency)}
    </Group>
  );
}
