import { createContext, useContext, useEffect, useState } from 'react';

import type { BotShape } from '@/components/live-bot';
import { supabase } from '@/lib/supabase';

import { forgetVault } from './vault';

/** admin = coordinator; clinician = the organisation's nurse or doctor (sees the clinical timeline) */
export type StaffRole = 'admin' | 'carer' | 'clinician';

/** Coordinators and clinicians open the clinical timeline; carers don't (the database says the same). */
export const seesTimeline = (role: StaffRole) => role === 'admin' || role === 'clinician';

export type StaffMember = {
  userId: string;
  orgId: string;
  orgName: string;
  role: StaffRole;
  name: string;
  email: string;
  /** The organisation's own bot, picked at sign-up; null until a coordinator picks it */
  bot: OrgBot | null;
};

export type OrgBot = { shape: BotShape };

export type StaffSession =
  | { status: 'loading' }
  | { status: 'signedOut' }
  /** Signed in, but not staff of any organisation (e.g. a family account in the same browser) */
  | { status: 'notStaff'; email: string }
  /** The check itself failed (connection, an expired session): never shown as "not staff" */
  | { status: 'error'; email: string; message: string }
  /** Staff, signed in with the email code, still without the second step: set it up, or type its code */
  | { status: 'mfaEnroll'; email: string }
  | { status: 'mfaVerify'; email: string }
  | { status: 'staff'; member: StaffMember };

async function load(): Promise<StaffSession> {
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  if (!user || user.is_anonymous) return { status: 'signedOut' };

  // First organisation only: one person working for two organisations comes later
  const membership = () =>
    supabase
      .from('org_members')
      .select('org_id, role, display_name, organizations (name, bot_shape)')
      .eq('user_id', user.id)
      .order('created_at')
      .limit(1)
      .maybeSingle();
  let { data: row, error } = await membership();
  if (error) {
    // Once more after a moment (a token being refreshed, a blip), then say what failed
    await new Promise((r) => setTimeout(r, 800));
    ({ data: row, error } = await membership());
  }
  if (error) return { status: 'error', email: user.email ?? '', message: error.message };
  if (!row) return { status: 'notStaff', email: user.email ?? '' };

  // Every staff member signs in with a second step; until then the database gives them nothing (not even
  // the organisation's name: only their own row above)
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.currentLevel !== 'aal2') {
    return { status: aal?.nextLevel === 'aal2' ? 'mfaVerify' : 'mfaEnroll', email: user.email ?? '' } as StaffSession;
  }

  type Org = { name: string; bot_shape: BotShape | null };
  const joined = row.organizations as Org | Org[] | null;
  const org = Array.isArray(joined) ? joined[0] : joined;
  return {
    status: 'staff',
    member: {
      userId: user.id,
      orgId: row.org_id,
      orgName: org?.name ?? '',
      role: row.role,
      // Staff made by hand before sign-up existed can have no name: never undefined for the pages
      name: row.display_name ?? '',
      email: user.email ?? '',
      bot: org?.bot_shape ? { shape: org.bot_shape } : null,
    },
  };
}

/** Pages that change who the staff member is (a new organisation, its bot) ask for the session again. */
const reloaders = new Set<() => void>();
export const reloadStaffSession = () => reloaders.forEach((f) => f());

/** Who is using the staff web, kept up to date on sign-in and sign-out. */
export function useStaffSession(): StaffSession {
  const [session, setSession] = useState<StaffSession>({ status: 'loading' });

  useEffect(() => {
    let live = true;
    // Only the latest check counts: an older one finishing late can't put back a stale answer
    let latest = 0;
    const refresh = () => {
      const n = ++latest;
      load().then((s) => live && n === latest && setSession(s));
    };
    refresh();
    reloaders.add(refresh);
    const { data } = supabase.auth.onAuthStateChange((event) => {
      // Signing out: the documents key and anything opened leave memory
      if (event === 'SIGNED_OUT') forgetVault();
      if (['SIGNED_IN', 'SIGNED_OUT', 'USER_UPDATED', 'MFA_CHALLENGE_VERIFIED'].includes(event)) refresh();
    });
    return () => {
      live = false;
      reloaders.delete(refresh);
      data.subscription.unsubscribe();
    };
  }, []);

  return session;
}

/** The signed-in staff member, for pages inside the staff layout (which only renders them for staff). */
export const StaffContext = createContext<StaffMember | null>(null);

export function useStaff(): StaffMember {
  const member = useContext(StaffContext);
  if (!member) throw new Error('useStaff() outside the staff layout');
  return member;
}
