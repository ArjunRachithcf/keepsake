// Sizes and likes (spec §4): what givers read before they choose, dated so they know how fresh it is. Shown on a person's
// page and on "About you" (/you, slice 4.8); whoever keeps the person (the person, a kid's parent) changes it in a sheet.
import { useId, useState } from 'react';
import { api, message, type Profile, type Size } from './api';
import { since } from './format';
import { t } from './i18n';
import { toast } from './toast';
import { AddRow, Field, Group, Notice, useBusy } from './ui';

export const hasProfile = (pr: Profile) => pr.sizes.length + pr.likes.length + pr.pleaseNo.length > 0;

/**
 * "About you"'s status on the Family tab (slice 4.8, Family tab row 4): "Shoes EU 38 · 3 likes", or, with nothing written
 * yet, that givers are guessing.
 */
export function profileStatus(pr: Profile): string {
  const one = pr.sizes.length === 1 ? pr.sizes[0]! : null;
  const parts = [
    one ? t('you.oneSize', { label: one.label, value: one.value }) : pr.sizes.length ? t('you.sizes', { n: pr.sizes.length }) : null,
    pr.likes.length ? t('you.likes', { n: pr.likes.length }) : null,
    pr.pleaseNo.length ? t('you.pleaseNo', { n: pr.pleaseNo.length }) : null,
  ].filter((x): x is string => x !== null);
  return parts.length ? parts.join(' · ') : t('you.nothingYet');
}

/** The group: each size, the likes and the "please no"s with when they were last changed; Change (or Add) for a keeper. */
export function ProfileGroup({ profile: pr, keeps, onChange }: { profile: Profile; keeps: boolean; onChange: () => void }) {
  if (!hasProfile(pr)) return keeps ? <Group title={t('profile.title')}><AddRow label={t('person.profileAdd')} onClick={onChange} /></Group> : null;
  return (
    <Group title={t('profile.title')} head={keeps ? <button type="button" className="btn btn-plain ks-narrow" onClick={onChange}>{t('person.profileChange')}</button> : undefined}>
      {pr.sizes.map((s) => <li key={`s-${s.label}`} className="row"><span className="row-main"><span className="row-label">{s.label}</span></span><span className="row-value">{s.value}</span></li>)}
      {pr.likes.length > 0 && <li className="row"><span className="row-main"><span className="row-label">{t('profile.likes')}</span><span className="row-foot">{since(pr.likesUpdatedAt)}</span></span><span className="row-value" style={{ whiteSpace: 'normal' }}>{pr.likes.join(', ')}</span></li>}
      {pr.pleaseNo.length > 0 && <li className="row"><span className="row-main"><span className="row-label">{t('profile.pleaseNo')}</span><span className="row-foot">{since(pr.pleaseNoUpdatedAt)}</span></span><span className="row-value" style={{ whiteSpace: 'normal' }}>{pr.pleaseNo.join(', ')}</span></li>}
      {pr.sizes.length > 0 && pr.sizesUpdatedAt && <li className="row"><span className="row-foot">{t('person.sizesSince', { since: since(pr.sizesUpdatedAt) })}</span></li>}
    </Group>
  );
}

const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);

export function ProfileForm({ personId, profile, onDone }: { personId: string; profile: Profile; onDone: () => void }) {
  const id = useId();
  const [sizes, setSizes] = useState(profile.sizes.map((s) => `${s.label}: ${s.value}`).join('\n'));
  const [likes, setLikes] = useState(profile.likes.join('\n'));
  const [pleaseNo, setPleaseNo] = useState(profile.pleaseNo.join('\n'));
  const [error, setError] = useState<string | null>(null);
  const [saving, guard] = useBusy();
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed: Size[] = [];
    for (const l of lines(sizes)) {
      const m = /^([^:]{1,40}):\s*(.{1,40})$/.exec(l);
      if (!m) return setError(t('person.sizesBad', { line: l }));
      parsed.push({ label: m[1]!.trim(), value: m[2]!.trim() });
    }
    if (!guard.start()) return;
    try { await api(`/people/${personId}/profile`, { method: 'PUT', body: { sizes: parsed, likes: lines(likes), pleaseNo: lines(pleaseNo) } }); onDone(); toast({ text: t('toast.profileSaved') }); } catch (err) { setError(message(err)); } finally { guard.end(); }
  };
  return (
    <form onSubmit={save} noValidate>
      <Field label={t('person.sizes')} id={`${id}-s`} hint={t('person.sizesHint')}>
        <textarea className="textarea" id={`${id}-s`} rows={4} value={sizes} onChange={(e) => setSizes(e.target.value)} aria-describedby={`${id}-s-hint`} />
      </Field>
      <Field label={t('profile.likes')} id={`${id}-l`} hint={t('person.likesHint')}>
        <textarea className="textarea" id={`${id}-l`} rows={4} value={likes} onChange={(e) => setLikes(e.target.value)} aria-describedby={`${id}-l-hint`} />
      </Field>
      <Field label={t('profile.pleaseNo')} id={`${id}-n`} hint={t('person.pleaseNoHint')}>
        <textarea className="textarea" id={`${id}-n`} rows={3} value={pleaseNo} onChange={(e) => setPleaseNo(e.target.value)} aria-describedby={`${id}-n-hint`} />
      </Field>
      {error && <Notice kind="error">{error}</Notice>}
      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={saving}>{t('person.profileSave')}</button>
    </form>
  );
}
