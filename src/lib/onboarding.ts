import { isAuthApiError } from '@supabase/supabase-js';
import type { Href } from 'expo-router';

import { missing } from '@/lib/found';
import { CONSENT_VERSION, ORG_CONSENT_VERSION } from '@/lib/consent';
import { loadMe } from '@/lib/me';
import { supabase } from '@/lib/supabase';

/**
 * Where a signed-in family member should go: the first onboarding step they have not done yet,
 * or the family app when it is all done. Pills and pairing are optional ("Lo haré luego"), so they are skipped.
 */
export async function nextFamilyRoute(userId: string): Promise<Href> {
  const found = await supabase
    .from('people')
    .select('family_id, display_name')
    .eq('user_id', userId)
    .eq('role', 'member')
    .order('created_at');
  if (!found.error && !found.data?.length) return '/onboarding/name';
  // No internet: Today (it says it couldn't load), never back to the start of the onboarding
  if (!found.data?.length) return '/family/today';
  // In several families: the one shown (a new one is set up right after it's made)
  const shown = await loadMe().catch(() => null);
  const me = found.data.find((r) => r.family_id === shown?.familyId) ?? found.data[0];

  // Every grandparent goes through shape, place and pills in turn (talk_time is set by the place step): the first one not done yet
  const { data: seniors, error } = await supabase
    .from('people')
    .select('id, display_name, talk_time')
    .eq('family_id', me.family_id)
    .eq('role', 'senior')
    .order('created_at');
  if (error) return '/family/today';
  if (!seniors?.length) return { pathname: '/onboarding/senior', params: { memberName: me.display_name } };
  const todo = seniors.find((s) => !s.talk_time);
  if (todo) {
    return { pathname: '/onboarding/shape', params: { seniorId: todo.id, seniorName: todo.display_name } };
  }

  return '/family/today';
}

/**
 * Where the app should open, from the saved session:
 * nobody → Welcome, a grandparent's phone → the family's Hoy (consent first), family → nextFamilyRoute().
 */
export async function startRoute(): Promise<Href | null> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return null;

  // The saved session can belong to a user that no longer exists (e.g. after "Borrar cuenta"):
  // ask the server, and if it is gone, clear it and start from Welcome.
  // Offline is not "gone": then keep the session, or the senior would have to pair again.
  const { error } = await supabase.auth.getUser();
  if (error && isAuthApiError(error)) {
    await supabase.auth.signOut({ scope: 'local' });
    return null;
  }

  if (session.user.is_anonymous) {
    const found = await supabase.from('people').select('id').eq('user_id', session.user.id).maybeSingle();
    // An anonymous session without a person is a pairing that never finished
    if (missing(found)) return null;
    // No internet: her phone, so the family's Hoy (it says there's no connection), never Welcome
    if (!found.data) return '/family/today';
    const { count, error } = await supabase
      .from('consents')
      .select('id', { count: 'exact', head: true })
      .eq('person_id', found.data.id)
      // Only the current text counts: a new one is shown once more before Home
      .in('version', [CONSENT_VERSION, ORG_CONSENT_VERSION])
      .is('revoked_at', null);
    // One app since Dec 2026: a grandparent sees the family's screens too
    return count || error ? '/family/today' : { pathname: '/consent', params: { personId: found.data.id } };
  }
  return nextFamilyRoute(session.user.id);
}
