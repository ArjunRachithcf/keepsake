// Anonymous questions (ADR 0008) and ideas (spec §3) on the screens: the Ask sheet (its promises, starter chips, then
// "Sent, anonymously" with Done), a person's answers, the questions waiting for you on My wishes, and the ideas kept
// for someone. The server never sends who asked; "yours" is all anyone learns, and only about their own.
import { useEffect, useId, useState } from 'react';
import { api, message, type AskedQuestion, type Celebration, type Celebrations, type Idea, type QuestionToAnswer } from './api';
import { batchAt, batchPromise, day, eitherOf, listOf } from './format';
import { Icon } from './icons';
import { Chips, Field, Group, Notice, Sheet, useConfirm, useBusy } from './ui';
import { WishForm } from './wish-form';
import { rich, t } from './i18n';
import type { Deciders } from './household';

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
export function AskSheet({ name, url, open, onClose, onSent, canTakeBack = true, kid }: {
  name: string; url: string; open: boolean; onClose: () => void; onSent: () => void; canTakeBack?: boolean;
  /** Set when `name` is a kid: who answers for them. */
  kid?: KidAnswers;
}) {
  const id = useId();
  const [text, setText] = useState('');
  const [sent, setSent] = useState<AskedQuestion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, guard] = useBusy();
  useEffect(() => { if (open) { setText(''); setSent(null); setError(null); } }, [open]);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guard.start()) return; setError(null);
    try { setSent(await api<AskedQuestion>(url, { method: 'POST', body: { text: text.trim() } })); onSent(); } catch (err) { setError(message(err)); } finally { guard.end(); }
  };
  const takeBack = async () => {
    if (!sent) return;
    if (!guard.start()) return; setError(null);
    try { await api(`/questions/${sent.id}`, { method: 'DELETE' }); onSent(); onClose(); } catch (err) { setError(message(err)); } finally { guard.end(); }
  };
  // One sheet throughout: once sent it turns into "Sent, anonymously", with Done.
  return (
    <Sheet open={open} onClose={onClose} closable={!sent}
      title={sent ? t('ask.sent') : t('ask.title', { name })}
      icon={sent ? <span className="sheet-icon" aria-hidden="true"><Icon name="check" /></span> : undefined}
      sub={sent ? (kid ? t('ask.sentSubKid', { kid: name, who: kid, when: batchAt(sent.on, sent.arrivesAt) }) : t('ask.sentSub', { name, when: batchAt(sent.on, sent.arrivesAt) })) : t('ask.sub')}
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
          <ul className="ks-promises">
            <li><Icon name="shield" /><span><b>{t('ask.anonymousTitle')}</b><small>{kid ? t('ask.anonymousKid', { kid: name, who: kid }) : t('ask.anonymous', { name })}</small></span></li>
            <li><Icon name="calendar" /><span><b>{batchPromise()}</b><small>{t('ask.morning')}</small></span></li>
            <li><Icon name="ask" /><span><b>{t('ask.oneAnswerTitle')}</b><small>{kid ? t('ask.oneAnswerKid', { kid: name, who: kid }) : t('ask.oneAnswer', { name })}</small></span></li>
          </ul>
          <Chips label={t('ask.startFrom')} value={'' as (typeof STARTERS)[number] | ''} options={STARTERS.map((k) => ({ id: k, label: t(k) }))} onChange={(k) => setText(k ? t(k) : '')} />
          <Field label={t('ask.label', { name })} id={`${id}-q`} hint={t('ask.hint')}>
            <textarea className="textarea" id={`${id}-q`} rows={3} maxLength={200} value={text} onChange={(e) => setText(e.target.value)} aria-describedby={`${id}-q-hint`} />
          </Field>
          {error && <Notice kind="error">{error}</Notice>}
          <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy || !text.trim()} aria-busy={busy}>{t('ask.send')}</button>
        </form>
      )}
    </Sheet>
  );
}

const QUESTION_STATES: Record<AskedQuestion['state'], true> = { waiting: true, open: true, answered: true, declined: true };
/** Only the questions of a state this release knows. A newer server's state renders no row, on a person's page or a
 * guest's, as a wish of an unknown state renders none (slice 0.8); the Record keeps the known ones exhaustive. */
export const knownQuestions = <Q extends Pick<AskedQuestion, 'state'>>(questions: Q[]): Q[] => questions.filter((q) => Object.hasOwn(QUESTION_STATES, q.state));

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
  const takeBack = async (q: AskedQuestion) => {
    if (!(await ask({ title: t('question.takeBackTitle'), body: kid ? t('question.takeBackBodyKid', { question: q.text, kid: name, who: kid }) : t('question.takeBackBody', { question: q.text, name }), confirm: t('question.takeBack'), dismiss: t('question.leaveIt') }))) return;
    try { await api(`/questions/${q.id}`, { method: 'DELETE' }); onChanged(); } catch (e) { setError(message(e)); }
  };
  return (
    <Group title={t('question.title')} footer={kid && youAnswer ? t('question.footKeeper', { kid: name, others: youAnswer.length ? 'some' : 'none', names: eitherOf(youAnswer) })
      : kid ? t('question.footKid', { kid: name, who: kid }) : t('question.foot', { name })}>
      {questions.length === 0 && <li className="row"><span className="row-sub">{t('question.none')}</span></li>}
      {questions.map((q) => (
        <li key={q.id} className="row is-top" data-row={q.id}>
          <span className="row-main">
            <span className="row-title wrap">{q.text}{q.mine && <span className="badge">{t('question.yours')}</span>}</span>
            <span className="row-sub wrap">{asked(q, name, kid)}</span>
          </span>
          {q.mine && q.state === 'waiting' && <span className="row-trail"><button type="button" className="btn btn-plain btn-sm" onClick={() => void takeBack(q)}>{t('question.takeBack')}</button></span>}
        </li>
      ))}
      {error && <li className="row"><p className="row-error" role="alert">{error}</p></li>}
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
  if (!questions.length) return null;
  // the kids these questions are for, if any (once each, by id): the reader answers for them, maybe beside another parent
  const kids = questions.filter((q, i, all) => q.for.id !== meId && all.findIndex((x) => x.for.id === q.for.id) === i).map((q) => q.for.name);
  const own = questions.some((q) => q.for.id === meId);
  const foot = !kids.length ? t('question.homeFoot')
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
              <span className="row-sub">{q.for.id === meId ? t('question.arrived', { date: day(q.on) }) : t('question.arrivedFor', { name: q.for.name, date: day(q.on) })}</span>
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
      <Sheet full={sheet?.kind === 'wish'} title={sheet?.kind === 'wish' ? t('question.wishInstead') : t('question.answer')} sub={sheet ? t('question.quoted', { text: sheet.q.text }) : undefined} open={sheet !== null} onClose={() => setSheet(null)}>
        {sheet?.kind === 'answer' && <AnswerForm q={sheet.q} kid={sheet.q.for.id !== meId} onDone={() => { setSheet(null); onChanged(); }} />}
        {sheet?.kind === 'wish' && (sheet.q.for.id === meId
          ? <WishForm personId={meId} celebrations={celebrations} answering={sheet.q.id} onDone={() => { setSheet(null); onChanged(); }} />
          : <KidWish q={sheet.q} onDone={() => { setSheet(null); onChanged(); }} />)}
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
    api<Celebrations>('/celebrations').then((r) => { if (live) setCs(r.upcoming.filter((c) => c.people.includes(q.for.id))); }, (e) => { if (live) setError(message(e)); });
    return () => { live = false; };
  }, [q.for.id]);
  if (error) return <Notice kind="error">{error}</Notice>;
  if (!cs) return <p className="hint">{t('shell.loading')}</p>;
  return <WishForm personId={q.for.id} celebrations={cs} answering={q.id} onDone={onDone} />;
}

function AnswerForm({ q, kid, onDone }: { q: QuestionToAnswer; kid: boolean; onDone: () => void }) {
  const id = useId();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await api(`/questions/${q.id}/answer`, { method: 'POST', body: { text: text.trim() } }); onDone(); } catch (err) { setError(message(err)); }
  };
  return (
    <form onSubmit={send} noValidate>
      <Field label={t('question.yourAnswer')} id={`${id}-a`} hint={kid ? t('question.answerHintKid', { kid: q.for.name }) : t('question.answerHint')}>
        <textarea className="textarea" id={`${id}-a`} rows={3} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} aria-describedby={`${id}-a-hint`} />
      </Field>
      {error && <Notice kind="error">{error}</Notice>}
      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={!text.trim()}>{t('question.sendAnswer')}</button>
    </form>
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
