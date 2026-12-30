// Questions (ADR 0008, 0019) and ideas (spec §3) on the screens: the Ask sheet (anonymous, or with one's name from
// slice 5.6; its promises, starter chips, then "Sent" with Done), a person's answers, the questions waiting for you on
// My wishes and the answers you gave, and the ideas kept for someone. The server never sends who asked an anonymous
// question; "yours" is all anyone learns, and only about their own. A named one names its asker to whoever answers.
import { useEffect, useId, useRef, useState } from 'react';
import { api, message, type AnswerGiven, type AnswerTo, type AskedQuestion, type Celebration, type Celebrations, type Idea, type PersonRef, type QuestionToAnswer } from './api';
import { batchAt, batchPromise, day, eitherOf, listOf } from './format';
import { Icon } from './icons';
import { Chips, Field, Group, Link, Notice, Sheet, useConfirm, useBusy } from './ui';
import { WishForm } from './wish-form';
import { rich, t } from './i18n';
import { useHousehold, type Deciders } from './household';
import { celebratedOn } from './blocks';

/**
 * A kid's questions go to the kid's parents (the admins while the kid has none), who answer them; the kid never sees
 * them (ADR 0008, spec §6). Where a question is to a kid, its sentences name whoever answers (slice 1.3).
 */
export type KidAnswers = Deciders['who'];

/** The questions the Ask sheet offers to start from: copy, so catalogue keys, each a whole question in the page's language. */
const STARTERS = ['ask.starterSize', 'ask.starterColour', 'ask.starterHave', 'ask.starterBig', 'ask.starterDoKeep'] as const;

/**
 * The Ask sheet: one question and its promises; once sent, "Sent, anonymously" says when it arrives, with "Take it
 * back" (a member's, while it waits) and "Done". `url`: where it goes (a person's, or a guest's).
 */
export function AskSheet({ name, url, open, onClose, onSent, canTakeBack = true, canSign = false, kid }: {
  name: string; url: string; open: boolean; onClose: () => void; onSent: () => void; canTakeBack?: boolean;
  /** Offers "With my name" (slice 5.6): on a person's page, never in a draw, whose point is not knowing who gives. */
  canSign?: boolean;
  /** Set when `name` is a kid: who answers for them. */
  kid?: KidAnswers;
}) {
  const id = useId();
  const [text, setText] = useState('');
  const [named, setNamed] = useState(false);
  const [sent, setSent] = useState<AskedQuestion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, guard] = useBusy();
  useEffect(() => { if (open) { setText(''); setNamed(false); setSent(null); setError(null); } }, [open]);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guard.start()) return; setError(null);
    try { setSent(await api<AskedQuestion>(url, { method: 'POST', body: { text: text.trim(), ...(named ? { named: true } : {}) } })); onSent(); } catch (err) { setError(message(err)); } finally { guard.end(); }
  };
  const signed = sent ? sent.named : named;
  const sentSub = !sent ? '' : sent.named ? (kid ? t('ask.sentNamedSubKid', { kid: name }) : t('ask.sentNamedSub', { name }))
    : kid ? t('ask.sentSubKid', { kid: name, who: kid, when: batchAt(sent.on, sent.arrivesAt) }) : t('ask.sentSub', { name, when: batchAt(sent.on, sent.arrivesAt) });
  const takeBack = async () => {
    if (!sent) return;
    if (!guard.start()) return; setError(null);
    try { await api(`/questions/${sent.id}`, { method: 'DELETE' }); onSent(); onClose(); } catch (err) { setError(message(err)); } finally { guard.end(); }
  };
  // One sheet throughout: once sent it turns into "Sent, anonymously", with Done.
  return (
    <Sheet open={open} onClose={onClose} closable={!sent}
      title={sent ? t(signed ? 'ask.sentNamed' : 'ask.sent') : t('ask.title', { name })}
      icon={sent ? <span className="sheet-icon" aria-hidden="true"><Icon name="check" /></span> : undefined}
      sub={sent ? sentSub : t(signed ? 'ask.subNamed' : 'ask.sub')}
      footer={sent ? <>
        {canTakeBack && sent.state === 'waiting' && <button type="button" className="btn" disabled={busy} onClick={() => void takeBack()}>{t('question.takeBack')}</button>}
        <button type="button" className="btn btn-primary" onClick={onClose} autoFocus>{t('ask.done')}</button>
      </> : undefined}>
      {sent ? (
        <>
          <ul className="group"><li className="row is-top"><span className="row-main"><span className="row-sub">{t('ask.yourQuestion')}</span><span className="row-title wrap">{sent.text}</span></span></li></ul>
          {error && <Notice kind="error">{error}</Notice>}
        </>
      ) : (
        <form onSubmit={send} noValidate>
          {canSign && <Chips label={t('ask.kindLabel')} value={named ? 'named' : 'anonymous'} options={[{ id: 'anonymous', label: t('ask.kindAnonymous') }, { id: 'named', label: t('ask.kindNamed') }]} onChange={(k) => setNamed(k === 'named')} />}
          {named ? (
            <ul className="ks-promises">
              <li><Icon name="people" /><span><b>{t('ask.namedTitle')}</b><small>{kid ? t('ask.namedKid', { kid: name }) : t('ask.named', { name })}</small></span></li>
              <li><Icon name="calendar" /><span><b>{t('ask.nowTitle')}</b><small>{kid ? t('ask.nowKid', { kid: name }) : t('ask.now', { name })}</small></span></li>
              <li><Icon name="ask" /><span><b>{t('ask.oneAnswerTitle')}</b><small>{kid ? t('ask.namedAnswerKid', { kid: name }) : t('ask.namedAnswer', { name })}</small></span></li>
            </ul>
          ) : (
            <ul className="ks-promises">
              <li><Icon name="shield" /><span><b>{t('ask.anonymousTitle')}</b><small>{kid ? t('ask.anonymousKid', { kid: name, who: kid }) : t('ask.anonymous', { name })}</small></span></li>
              <li><Icon name="calendar" /><span><b>{batchPromise()}</b><small>{t('ask.morning')}</small></span></li>
              <li><Icon name="ask" /><span><b>{t('ask.oneAnswerTitle')}</b><small>{`${kid ? t('ask.oneAnswerKid', { kid: name, who: kid }) : t('ask.oneAnswer', { name })} ${t('ask.appears', { name })}`}</small></span></li>
            </ul>
          )}
          <Chips label={t('ask.startFrom')} value={'' as (typeof STARTERS)[number] | ''} options={STARTERS.map((k) => ({ id: k, label: t(k) }))} onChange={(k) => setText(k ? t(k) : '')} />
          <Field label={t('ask.label', { name })} id={`${id}-q`} hint={named ? t('ask.hint') : `${t('ask.hint')} ${t('ask.hintAnonymous')}`}>
            <textarea className="textarea" id={`${id}-q`} rows={3} maxLength={200} value={text} onChange={(e) => setText(e.target.value)} aria-describedby={`${id}-q-hint`} />
          </Field>
          {error && <Notice kind="error">{error}</Notice>}
          <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy || !text.trim()} aria-busy={busy}>{t(named ? 'ask.sendNamed' : 'ask.send')}</button>
        </form>
      )}
    </Sheet>
  );
}

const QUESTION_STATES: Record<AskedQuestion['state'], true> = { waiting: true, open: true, answered: true, declined: true };
/** Only the questions of a state this release knows. A newer server's state renders no row, on a person's page or a
 * guest's, as a wish of an unknown state renders none (slice 0.8); the Record keeps the known ones exhaustive. */
export const knownQuestions = <Q extends Pick<AskedQuestion, 'state'>>(questions: Q[]): Q[] => questions.filter((q) => Object.hasOwn(QUESTION_STATES, q.state));

/** Whom an answer is for, when it is not everyone giving: a named question's asker alone (slice 5.6). */
const forAsker = (q: Pick<AskedQuestion, 'to' | 'mine' | 'from'>) => q.to !== 'asker' ? null
  : q.mine ? t('question.toYou') : q.from ? t('question.toAsker', { name: q.from.name }) : t('question.toAskerAny');

/**
 * Whether an answer looks like an address (slice 5.6): a number beside a named street ("rue des Lilas", "Baker Street",
 * "Musterstrasse"); a house number, then a postcode and a place after a comma or on the next line; a British postcode,
 * a PO box or an Indian PIN. Then a one-time hint offers "Where parcels go", which kids and guests never read, in its
 * place. A hint, so a miss costs nothing, but a stray one asks about parcels off topic: one signal alone ("Size 38,
 * via the shop", "Lego 75192 Millennium Falcon") is not enough (5.6 review).
 */
const STREET_BEFORE = new Set(['rue', 'avenue', 'av', 'chemin', 'ch', 'route', 'rte', 'boulevard', 'bd', 'allée', 'impasse', 'quai', 'via', 'viale', 'corso']);
const STREET_AFTER = new Set(['street', 'st', 'road', 'rd', 'lane', 'drive', 'crescent', 'marg', 'nagar']);
const PARTICLE = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'di', 'del', 'della', 'dei', 'degli']);
/** Capitalised at the start of a sentence, never a street's name: "A road bike". */
const NOT_A_NAME = new Set(['a', 'an', 'the', 'my', 'our', 'your', 'any', 'one', 'this', 'that', 'no']);
const STREET_JOINED = /\p{L}(?:stra(?:ss|ß)e|str\.|weg|gasse|platz|allee)(?=$|[\s,.\d])|(?:^|[\s,])(?:मार्ग|नगर|गली|റോഡ്|നഗർ)(?=$|[\s,.])/iu;
const capitalised = (w: string | undefined) => w !== undefined && /^\p{Lu}/u.test(w.replace(/^d['’]/i, ''));
function namesStreet(s: string): boolean {
  const words = s.split(/[\s,;]+/).filter(Boolean);
  return STREET_JOINED.test(s) || words.some((w, i) => {
    const word = w.toLowerCase().replace(/\.$/, '');
    if (STREET_AFTER.has(word)) {
      // the house number comes before the street's name here ("221B Baker Street", "14 Abbey Mill Road"), a name of one
      // to three capitalised words: "Abbey Road 2" is a record, "Sesame Street 3" a show (5.6 review)
      let j = i - 1;
      while (j >= 0 && j > i - 4 && capitalised(words[j]) && !NOT_A_NAME.has(words[j]!.toLowerCase())) j--;
      return j < i - 1 && j >= 0 && /^\d[\d/-]*\p{L}?$/u.test(words[j]!);
    }
    if (!STREET_BEFORE.has(word)) return false;
    let j = i + 1;
    while (words[j] !== undefined && PARTICLE.has(words[j]!.toLowerCase())) j++;
    return capitalised(words[j]);
  });
}
export function looksLikeAddress(text: string): boolean {
  const s = text.normalize('NFC');
  return (/\d/.test(s) && namesStreet(s))
    || /\p{L}\s+\d{1,4}[a-z]?\s*[,\n]\s*\d{4,6}\s+\p{Lu}\p{Ll}+/u.test(s)
    || /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/.test(s)
    || /\bP\.?\s?O\.?\s?Box\b/i.test(s)
    || /(?:PIN|पिन|പിൻ)\s*(?:code|कोड|കോഡ്)?\s*:?\s*\d{3}\s?\d{3}/iu.test(s);
}

/**
 * The one-time hint after an answer that looks like an address (slice 5.6, ADR 0019): "Where parcels go" keeps one for
 * the grown-ups who share a circle with the person, never kids or guests. Its first offer, to everyone, takes the address
 * out of the answer, which everyone it is for reads (5.6 review); an admin may then set "Where parcels go" in Family
 * settings, told that the answer shows the address until it is taken out.
 */
function AddressHint({ forName, onTakeOut, onKeep }: { forName: string | null; onTakeOut: () => void; onKeep: () => void }) {
  const { me } = useHousehold();
  const admin = me.role === 'admin';
  return (
    <>
      <Notice title={t('question.addressTitle')}>
        {/* whose home it is: the person the answer is for, when the reader answers or moderates for them (5.6 review) */}
        <p>{forName ? t('question.addressBodyFor', { name: forName }) : t('question.addressBody')}</p>
        <p>{admin ? t('question.addressAdminNote') : t('question.addressAsk')}</p>
      </Notice>
      <div className="ks-wish-actions">
        <button type="button" className="btn btn-primary" onClick={onTakeOut} autoFocus>{t('question.addressTakeOut')}</button>
        {admin && <Link to="/household" className="btn" onFollow={onKeep}>{t('question.addressAdmin')}</Link>}
        <button type="button" className="btn btn-plain" onClick={onKeep}>{t('question.addressKeep')}</button>
      </div>
    </>
  );
}

/** Who reads a named question's answer, chosen by whoever answers (slice 5.6): its asker alone, or everyone giving. */
function AnswerToChips({ value, onChange, from, kid }: { value: AnswerTo; onChange: (v: AnswerTo) => void; from: PersonRef | null; kid: string | null }) {
  return (
    <Chips label={t('question.to')} value={value} onChange={onChange} options={[
      { id: 'asker', label: from ? t('question.toAskerChoice', { name: from.name }) : t('question.toAskerChoiceAny') },
      { id: 'givers', label: kid ? t('question.toGiversChoiceKid', { kid }) : t('question.toGiversChoice') },
    ]} />
  );
}

/**
 * Whether the reader chooses whom a named answer is for: only those who answer for its person do; an admin who
 * moderates an answer changes its words, never that (5.6 review). The server says so (`choosesTo`), since `from` is
 * null for an answerer too once its asker left or they no longer see them. Home's answers are all the reader's to choose.
 */
const choosesWhom = (q: Pick<AskedQuestion, 'choosesTo'> | Pick<AnswerGiven, 'named' | 'for'>) => 'for' in q ? q.named : q.choosesTo === true;

/**
 * Changing an answer (slice 5.6): its words, unless it is a wish, and for a named question whom it is for. The same
 * one-time hint follows words that look like an address. `takeOut`: opened from that hint, to take the address out of
 * the words, or delete the answer instead (5.6 review). `forName`: whose answer it is, when not the reader's own.
 * `onWrote`: told as soon as a save is through, before the hint, so closing the sheet there reloads too.
 */
function EditAnswerForm({ q, choosesTo, kid, forName, takeOut: fromHint = false, onWrote, onDone }: {
  q: Pick<AnswerGiven, 'id' | 'answer' | 'from' | 'to'>; choosesTo: boolean; kid: string | null; forName: string | null; takeOut?: boolean;
  onWrote?: () => void; onDone: () => void;
}) {
  const id = useId();
  // what the server holds now: it changes when a save is followed by the hint and "Take it out of the answer"
  const [saved, setSaved] = useState({ answer: q.answer, to: q.to });
  const [text, setText] = useState(q.answer ?? '');
  const [to, setTo] = useState<AnswerTo>(q.to);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState(false);
  const [takeOut, setTakeOut] = useState(fromHint);
  const [busy, guard] = useBusy();
  const removeAnswer = useRemoveAnswer(onDone, setError);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guard.start()) return; setError(null);
    const words = saved.answer !== null && text.trim() !== saved.answer ? text.trim() : undefined;
    try {
      await api(`/questions/${q.id}/answer`, { method: 'PATCH', body: { ...(words !== undefined ? { text: words } : {}), ...(choosesTo && to !== saved.to ? { to } : {}) } });
      setSaved({ answer: words ?? saved.answer, to: choosesTo ? to : saved.to });
      onWrote?.();
      if (words !== undefined && looksLikeAddress(words)) setHint(true); else onDone();
    } catch (err) { setError(message(err)); } finally { guard.end(); }
  };
  if (hint) return <AddressHint forName={forName} onTakeOut={() => { setHint(false); setTakeOut(true); }} onKeep={onDone} />;
  const unchanged = (saved.answer === null || text.trim() === saved.answer) && (!choosesTo || to === saved.to);
  return (
    <form onSubmit={send} noValidate>
      {choosesTo && <AnswerToChips value={to} onChange={setTo} from={q.from} kid={kid} />}
      {saved.answer !== null && (
        <Field label={t('question.yourAnswer')} id={`${id}-a`} hint={takeOut ? t('question.takeOutHint') : undefined}>
          <textarea className="textarea" id={`${id}-a`} rows={3} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} autoFocus={takeOut}
            aria-describedby={takeOut ? `${id}-a-hint` : undefined} />
        </Field>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy || unchanged || (saved.answer !== null && !text.trim())} aria-busy={busy}>{t('question.saveAnswer')}</button>
      {takeOut && <button type="button" className="btn btn-plain btn-block" onClick={() => void removeAnswer({ id: q.id, answer: saved.answer })}>{t('question.removeInstead')}</button>}
    </form>
  );
}

/**
 * A sheet whose form writes before its last step (an answer sent or changed, then the address hint): closing it there
 * with X, Escape, the scrim or a swipe reloads as finishing does, so the page never shows the question still waiting or
 * the old words while the new ones are live (5.6 review). `done` finishes (and always reloads), `close` is the sheet's own.
 */
function useWrites(shut: () => void, onChanged: () => void) {
  const wrote = useRef(false);
  return {
    wrote: () => { wrote.current = true; },
    close: () => { shut(); if (wrote.current) { wrote.current = false; onChanged(); } },
    done: () => { wrote.current = false; shut(); onChanged(); },
  };
}

/** Deleting an answer (slice 5.6): asked first; the question waits for an answer again. */
function useRemoveAnswer(onChanged: () => void, setError: (e: string | null) => void) {
  const ask = useConfirm();
  return async (q: Pick<AnswerGiven, 'id' | 'answer'>) => {
    if (!(await ask({ title: t('question.removeAnswerTitle'), body: q.answer !== null ? t('question.removeAnswerBody', { answer: q.answer }) : t('question.removeAnswerBodyWish'), confirm: t('question.removeAnswer'), dismiss: t('question.keepAnswer'), destructive: true }))) return;
    try { await api(`/questions/${q.id}/answer`, { method: 'DELETE' }); onChanged(); } catch (e) { setError(message(e)); }
  };
}

const asked = (q: AskedQuestion, name: string, kid: KidAnswers | undefined) => q.state === 'waiting'
  ? (q.mine ? t('question.arrives', { when: batchAt(q.on, q.arrivesAt) })
    : kid ? t('question.reachesKid', { kid: name, who: kid, when: batchAt(q.on, q.arrivesAt) }) : t('question.reaches', { when: batchAt(q.on, q.arrivesAt) }))
  : q.state === 'open' ? t('question.noAnswer')
    : q.state === 'declined' ? (kid ? t('question.declinedKid', { kid: name, who: kid }) : t('question.declined'))
      : q.wish ? t('question.answeredWish', { wish: q.wish.name }) : t('question.quoted', { text: q.answer ?? '' });

/** A person's questions as a giver sees them: answers for everyone giving; yours marked, with when it arrives. */
export function QuestionsGroup({ name, questions: all, onAsk, onChanged, kid, youAnswer }: {
  name: string; questions: AskedQuestion[]; onAsk?: () => void; onChanged: () => void;
  /** Set when `name` is a kid: who answers for them. */
  kid?: KidAnswers;
  /** Set when the reader is one who answers for the kid: the others who do too (none when it is the reader alone). */
  youAnswer?: string[];
}) {
  const questions = knownQuestions(all);
  const ask = useConfirm();
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<AskedQuestion | null>(null);
  const removeAnswer = useRemoveAnswer(onChanged, setError);
  const edits = useWrites(() => setEditing(null), onChanged);
  const takeBack = async (q: AskedQuestion) => {
    if (!(await ask({ title: t('question.takeBackTitle'), body: kid ? t('question.takeBackBodyKid', { question: q.text, kid: name, who: kid }) : t('question.takeBackBody', { question: q.text, name }), confirm: t('question.takeBack'), dismiss: t('question.leaveIt') }))) return;
    try { await api(`/questions/${q.id}`, { method: 'DELETE' }); onChanged(); } catch (e) { setError(message(e)); }
  };
  return (
    <Group title={t('question.title')} footer={`${kid && youAnswer ? t('question.footKeeper', { kid: name, others: youAnswer.length ? 'some' : 'none', names: eitherOf(youAnswer) })
      : kid ? t('question.footKid', { kid: name, who: kid }) : t('question.foot', { name })}${questions.some((q) => q.named) ? ` ${t('question.footNamed')}` : ''}`}>
      {questions.length === 0 && <li className="row"><span className="row-sub">{t('question.none')}</span></li>}
      {questions.map((q) => (
        <li key={q.id} className="row is-top" data-row={q.id}>
          <span className="row-main">
            <span className="row-title wrap">{q.text}{q.mine && <span className="badge">{t('question.yours')}</span>}{q.mine && q.named && <span className="badge">{t('question.signed')}</span>}</span>
            {/* a named question's asker, to those who answer for the person (slice 5.6) */}
            {q.from && <span className="row-sub">{t('question.from', { name: q.from.name })}</span>}
            <span className="row-sub wrap">{asked(q, name, kid)}{forAsker(q) && <span className="badge">{forAsker(q)}</span>}{q.edited && <span className="badge">{t('question.edited')}</span>}</span>
            {q.mayEdit && (
              <span className="ks-wish-actions">
                {q.answer !== null || choosesWhom(q) ? <button type="button" className="btn btn-sm" onClick={() => setEditing(q)}>{t('question.change')}<span className="sr-only">: {q.text}</span></button> : null}
                <button type="button" className="btn btn-sm btn-plain" onClick={() => void removeAnswer(q)}>{t('question.removeAnswer')}<span className="sr-only">: {q.text}</span></button>
              </span>
            )}
          </span>
          {q.mine && q.state === 'waiting' && <span className="row-trail"><button type="button" className="btn btn-plain btn-sm" onClick={() => void takeBack(q)}>{t('question.takeBack')}</button></span>}
        </li>
      ))}
      {error && <li className="row"><p className="row-error" role="alert">{error}</p></li>}
      <Sheet title={t('question.changeAnswer')} sub={editing ? t('question.quoted', { text: editing.text }) : undefined} open={editing !== null} onClose={edits.close}>
        {editing && <EditAnswerForm q={{ ...editing, to: editing.to ?? 'givers' }} choosesTo={choosesWhom(editing)} kid={kid ? name : null} forName={name} onWrote={edits.wrote} onDone={edits.done} />}
      </Sheet>
      {onAsk && (
        <li>
          <button type="button" className="row row-link row-action" onClick={onAsk}>
            <span className="row-lead" style={{ color: 'var(--accent)' }}><Icon name="ask" className="icon icon-md" /></span>
            <span className="row-main"><span className="row-label">{t('question.askSomething', { name })}</span></span>
            <Icon name="chevronRight" className="icon row-chev" />
          </button>
        </li>
      )}
    </Group>
  );
}

/** The questions waiting for you (and for your kids) on My wishes: answer, add a wish instead, or rather not. */
export function HomeQuestions({ questions, meId, celebrations, onChanged }: { questions: QuestionToAnswer[]; meId: string; celebrations: Celebration[]; onChanged: () => void }) {
  const [sheet, setSheet] = useState<{ q: QuestionToAnswer; kind: 'answer' | 'wish' } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const writes = useWrites(() => setSheet(null), onChanged);
  if (!questions.length) return null;
  // the kids these questions are for, if any (once each, by id): the reader answers for them, maybe beside another parent
  const kids = questions.filter((q, i, all) => q.for.id !== meId && all.findIndex((x) => x.for.id === q.for.id) === i).map((q) => q.for.name);
  const own = questions.some((q) => q.for.id === meId);
  // a question asked with a name says whose it is, to the reader alone (slice 5.6): "you never learn who" is not said then
  const named = questions.filter((q) => q.named).length;
  const foot = named ? t(named === questions.length ? 'question.homeFootNamed' : 'question.homeFootMixed')
    : !kids.length ? t('question.homeFoot')
      : own ? t('question.homeFootBoth', { all: listOf([t('question.you'), ...kids]) })
        : t('question.homeFootKids', { kids: listOf(kids), count: kids.length === 1 ? 'one' : 'several' });
  const decline = async (q: QuestionToAnswer) => {
    try { await api(`/questions/${q.id}/decline`, { method: 'POST' }); onChanged(); } catch (e) { setError(message(e)); }
  };
  return (
    <>
      <Group title={t('question.forYou')} footer={foot}>
        {questions.map((q) => (
          <li key={q.id} className="row is-top" data-row={q.id}>
            <span className="row-main">
              <span className="row-title wrap">{q.text}</span>
              <span className="row-sub">{q.named
                ? (q.for.id === meId ? t('question.fromArrived', { asker: q.from?.name ?? t('person.someone'), date: day(q.on) }) : t('question.fromArrivedFor', { asker: q.from?.name ?? t('person.someone'), name: q.for.name, date: day(q.on) }))
                : q.for.id === meId ? t('question.arrived', { date: day(q.on) }) : t('question.arrivedFor', { name: q.for.name, date: day(q.on) })}</span>
              <span className="ks-wish-actions">
                <button type="button" className="btn btn-sm btn-primary" onClick={() => setSheet({ q, kind: 'answer' })}>{t('question.answer')}</button>
                <button type="button" className="btn btn-sm" onClick={() => setSheet({ q, kind: 'wish' })}>{t('question.wishInstead')}</button>
                <button type="button" className="btn btn-sm btn-plain" onClick={() => void decline(q)}>{t('question.ratherNot')}<span className="sr-only">: {q.text}</span></button>
              </span>
            </span>
          </li>
        ))}
      </Group>
      {error && <Notice kind="error">{error}</Notice>}
      <Sheet full={sheet?.kind === 'wish'} title={sheet?.kind === 'wish' ? t('question.wishInstead') : t('question.answer')} sub={sheet ? t('question.quoted', { text: sheet.q.text }) : undefined} open={sheet !== null} onClose={writes.close}>
        {sheet?.kind === 'answer' && <AnswerForm q={sheet.q} kid={sheet.q.for.id !== meId} onWrote={writes.wrote} onDone={writes.done} />}
        {sheet?.kind === 'wish' && (sheet.q.for.id === meId
          ? <WishForm personId={meId} celebrations={celebrations} answering={sheet.q.id} onDone={writes.done} />
          : <KidWish q={sheet.q} onDone={writes.done} />)}
      </Sheet>
    </>
  );
}

/** A kid's question answered with a wish: the wish is the kid's, so it offers the kid's own celebrations. */
function KidWish({ q, onDone }: { q: QuestionToAnswer; onDone: () => void }) {
  const [cs, setCs] = useState<Celebration[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api<Celebrations>('/celebrations').then((r) => { if (live) setCs(r.upcoming.filter((c) => celebratedOn(c).includes(q.for.id))); }, (e) => { if (live) setError(message(e)); });
    return () => { live = false; };
  }, [q.for.id]);
  if (error) return <Notice kind="error">{error}</Notice>;
  if (!cs) return <p className="hint">{t('shell.loading')}</p>;
  return <WishForm personId={q.for.id} celebrations={cs} answering={q.id} onDone={onDone} />;
}

/** Answering in words (slice 5.6). `onWrote`: told once the answer is sent, before the address hint (5.6 review). */
function AnswerForm({ q, kid, onWrote, onDone }: { q: QuestionToAnswer; kid: boolean; onWrote: () => void; onDone: () => void }) {
  const id = useId();
  const [text, setText] = useState('');
  // a named question's answer is for its asker alone unless the answerer chooses everyone giving (slice 5.6)
  const [to, setTo] = useState<AnswerTo>('asker');
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState(false);
  const [takeOut, setTakeOut] = useState(false);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api(`/questions/${q.id}/answer`, { method: 'POST', body: { text: text.trim(), ...(q.named ? { to } : {}) } });
      onWrote();
      if (looksLikeAddress(text)) setHint(true); else onDone();
    } catch (err) { setError(message(err)); }
  };
  // the answer is sent: taking the address out changes it, as "Change" would (5.6 review)
  if (takeOut) return <EditAnswerForm q={{ id: q.id, answer: text.trim(), from: q.from, to: q.named ? to : 'givers' }} choosesTo={false} kid={null} forName={kid ? q.for.name : null} takeOut onDone={onDone} />;
  if (hint) return <AddressHint forName={kid ? q.for.name : null} onTakeOut={() => setTakeOut(true)} onKeep={onDone} />;
  const hintText = q.named && to === 'asker' ? (q.from ? t('question.answerHintAsker', { name: q.from.name }) : t('question.answerHintAskerAny'))
    : kid ? t('question.answerHintKid', { kid: q.for.name }) : t('question.answerHint');
  return (
    <form onSubmit={send} noValidate>
      {q.named && <AnswerToChips value={to} onChange={setTo} from={q.from} kid={kid ? q.for.name : null} />}
      <Field label={t('question.yourAnswer')} id={`${id}-a`} hint={hintText}>
        <textarea className="textarea" id={`${id}-a`} rows={3} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} aria-describedby={`${id}-a-hint`} />
      </Field>
      {error && <Notice kind="error">{error}</Notice>}
      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={!text.trim()}>{t('question.sendAnswer')}</button>
    </form>
  );
}

/**
 * The answers the reader gave, for themselves and for those whose lists they keep (slice 5.6), on My wishes: each may be
 * changed or deleted, and a deleted one puts its question back among those waiting for an answer.
 */
export function HomeAnswers({ answers, meId, onChanged }: { answers: AnswerGiven[]; meId: string; onChanged: () => void }) {
  const [editing, setEditing] = useState<AnswerGiven | null>(null);
  const [error, setError] = useState<string | null>(null);
  const removeAnswer = useRemoveAnswer(onChanged, setError);
  const edits = useWrites(() => setEditing(null), onChanged);
  if (!answers.length) return null;
  return (
    <>
      <Group title={t('answers.title')} footer={t('answers.foot')}>
        {answers.map((a) => (
          <li key={a.id} className="row is-top" data-row={a.id}>
            <span className="row-main">
              <span className="row-title wrap">{a.text}</span>
              {(a.for.id !== meId || a.from) && <span className="row-sub">{[a.for.id !== meId ? t('answers.for', { name: a.for.name }) : null, a.from ? t('question.from', { name: a.from.name }) : null].filter(Boolean).join(' · ')}</span>}
              <span className="row-sub wrap">{a.wish ? t('question.answeredWish', { wish: a.wish.name }) : t('question.quoted', { text: a.answer ?? '' })}{forAsker({ ...a, mine: false }) && <span className="badge">{forAsker({ ...a, mine: false })}</span>}{a.edited && <span className="badge">{t('question.edited')}</span>}</span>
              <span className="ks-wish-actions">
                {(a.answer !== null || choosesWhom(a)) && <button type="button" className="btn btn-sm" onClick={() => setEditing(a)}>{t('question.change')}<span className="sr-only">: {a.text}</span></button>}
                <button type="button" className="btn btn-sm btn-plain" onClick={() => void removeAnswer(a)}>{t('question.removeAnswer')}<span className="sr-only">: {a.text}</span></button>
              </span>
            </span>
          </li>
        ))}
      </Group>
      {error && <Notice kind="error">{error}</Notice>}
      <Sheet title={t('question.changeAnswer')} sub={editing ? t('question.quoted', { text: editing.text }) : undefined} open={editing !== null} onClose={edits.close}>
        {editing && <EditAnswerForm q={editing} choosesTo={choosesWhom(editing)} kid={editing.for.id !== meId ? editing.for.name : null} forName={editing.for.id !== meId ? editing.for.name : null} onWrote={edits.wrote} onDone={edits.done} />}
      </Sheet>
    </>
  );
}

/** Ideas kept for someone: the other grown-ups see them; the person and kids never do. */
export function IdeasGroup({ personId, name, ideas, onChanged }: { personId: string; name: string; ideas: Idea[]; onChanged: () => void }) {
  const id = useId();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const run = async (f: () => Promise<unknown>) => { setError(null); try { await f(); onChanged(); } catch (e) { setError(message(e)); } };
  return (
    <Group title={t('idea.title')} footer={t('idea.foot', { name })}>
      {ideas.map((i) => (
        <li key={i.id} className="row" data-row={i.id}>
          <span className="row-main">
            <span className="row-title wrap">{i.text}</span>
            <span className="row-sub">{i.mine ? t('idea.yours') : i.by ? t('idea.from', { name: i.by.name }) : t('idea.fromSomeone')}</span>
          </span>
          {i.mine && <span className="row-trail"><button type="button" className="btn btn-plain btn-sm" onClick={() => void run(() => api(`/ideas/${i.id}`, { method: 'DELETE' }))}>{rich('idea.remove', { idea: i.text }, { sr: (c) => <span key="sr" className="sr-only">{c}</span> })}</button></span>}
        </li>
      ))}
      <li className="row">
        <form className="row-form" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api(`/people/${personId}/ideas`, { method: 'POST', body: { text: text.trim() } }); setText(''); }); }}>
          <label className="sr-only" htmlFor={`${id}-i`}>{t('idea.label', { name })}</label>
          <input className="input" id={`${id}-i`} maxLength={200} placeholder={t('idea.label', { name })} value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
          <button type="submit" className="btn btn-sm" disabled={!text.trim()}>{t('idea.keep')}</button>
        </form>
      </li>
      {error && <li className="row"><p className="row-error" role="alert">{error}</p></li>}
    </Group>
  );
}
