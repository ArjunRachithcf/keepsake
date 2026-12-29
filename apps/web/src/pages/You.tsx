// "About you" at /you (slice 4.8, Family answer 2: a profile, not a preview of one's page): the one home of what is about
// oneself and not a wish. Your birthday and whether the family reads your age, your sizes and likes, the name you go by
// (and what a kid you decide for calls you), and, for a kid, who your parents are. Your own list is on Wishes only, and
// this page links there. The Family tab's "You" row and the account sheet's "About you" open it; /family/{your id}
// comes here too (App.tsx). Under Family, one step in: its Back goes to Family.
import { useCallback, useEffect, useState } from 'react';
import { api, message, type PersonPage } from '../api';
import { BirthdayForm } from '../birthday';
import { birthdayText } from '../format';
import { decidersOf, useHousehold, useMyDay } from '../household';
import { t } from '../i18n';
import { Icon } from '../icons';
import { Loading } from '../logo';
import { MakingGroup } from '../making';
import { NamesGroup } from '../names';
import { ParentsGroup } from '../parents';
import { ProfileForm, ProfileGroup } from '../profile';
import { RemovedGroup } from '../removed';
import { PersonCircles } from '../circles';
import { knownWishes } from '../wish';
import { Group, Link, Notice, PageHead, Sheet, TopLine } from '../ui';

export function You() {
  const { me, household } = useHousehold();
  const [page, setPage] = useState<PersonPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'birthday' | 'profile' | null>(null);
  const { zone, newest } = useMyDay();
  const load = useCallback(async () => {
    const last = newest();
    try {
      const p = await api<PersonPage>(`/people/${me.id}`);
      if (!last()) return;
      setPage(p);
      setError(null);
    } catch (e) { if (last()) setError(message(e)); }
  }, [me.id, newest]);
  useEffect(() => { void load(); }, [load, zone]);

  const head = <><TopLine back={{ to: '/family', label: t('tab.family') }} /><PageHead title={t('account.aboutYou')} sub={t('you.sub')} /></>;
  if (!page) return <>{head}{error ? <Notice kind="error">{error}</Notice> : <Loading />}</>;
  const p = page.person;
  const b = p.birthday;
  // with a year, whether the family reads the age you turn (slice 4.3); a birthday without one says nothing of an age
  const age = b && b.length === 10 ? t((p.showAge ?? true) ? 'birthdayForm.ageShownSelf' : 'birthdayForm.ageHiddenSelf') : null;
  const wishes = knownWishes(page.wishes).length;
  // a kid with no parent they see is told nothing of who keeps their list (slice 4.2): their parents may be in a circle
  // they are not in
  const parents = p.role === 'kid' && !decidersOf(p, household.people, me).unnamed;
  return (
    <>
      {head}
      {error && <Notice kind="error">{error}</Notice>}
      <div className="ks-you">
        <Group title={t('birthday.yours')}>
          <li className="row">
            <span className="row-main"><span className="row-label">{b ? birthdayText(b) : t('you.noBirthday')}</span>{age && <span className="row-sub wrap">{age}</span>}</span>
            {p.setsBirthday && <span className="row-trail"><button type="button" className="btn btn-sm" onClick={() => setSheet('birthday')}>{t(b ? 'person.changeBirthday' : 'person.addYourBirthday')}</button></span>}
          </li>
        </Group>
        <ProfileGroup profile={page.profile} keeps={page.keeps} onChange={() => setSheet('profile')} />
        <NamesGroup page={page} onChanged={load} />
        {/* your list lives on Wishes only (Family tab "What moves" row 1): linked, not shown twice */}
        <Group title={t('you.wishes')}>
          <li><Link to="/" className="row row-link">
            <span className="row-main"><span className="row-title">{t('you.wishesRow')}</span><span className="row-sub wrap">{t('person.count', { n: wishes })}</span></span>
            <Icon name="chevronRight" className="icon row-chev" />
          </Link></li>
        </Group>
        {parents && <ParentsGroup kid={p} onChanged={load} />}
        {page.making && page.making.length > 0 && <MakingGroup kid={p.name} self notes={page.making} onChanged={load} />}
        {page.removed && page.removed.length > 0 && <RemovedGroup kid={p.name} self removed={page.removed} onChanged={load} />}
        {me.role === 'admin' && household.circles && <PersonCircles person={p} />}
      </div>
      <Sheet title={sheet === 'birthday' ? t('birthday.yours') : t('profile.title')} open={sheet !== null} onClose={() => setSheet(null)}>
        {sheet === 'birthday' && <BirthdayForm person={p} onDone={() => { setSheet(null); void load(); }} />}
        {sheet === 'profile' && <ProfileForm personId={p.id} profile={page.profile} onDone={() => { setSheet(null); void load(); }} />}
      </Sheet>
    </>
  );
}
