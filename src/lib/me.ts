import { useEffect, useState } from 'react';

import { supabase } from '@/lib/supabase';

/**
 * Who is using Hilo on this phone, in their family: a family member, or a grandparent.
 * Since December 2026 there is one app for everyone: a grandparent enters with their code and sees the
 * family's screens, so a few screens ask this to hide what makes no sense for them (calling themselves,
 * "nobody has called her for 3 days").
 */
export type Me = {
  personId: string;
  familyId: string;
  /** 'senior' = a grandparent on their own phone */
  role: 'senior' | 'member';
  name: string;
  timezone: string;
};

let cached: { userId: string; me: Me | null } | null = null;

/** This user's row (null when signed out or offline). Kept for the session: the role does not change. */
export async function loadMe(): Promise<Me | null> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const userId = session?.user.id;
  if (!userId) return null;
  if (cached?.userId === userId && cached.me) return cached.me;
  const { data } = await supabase
    .from('people')
    .select('id, family_id, role, display_name, timezone')
    .eq('user_id', userId)
    .limit(1)
    .maybeSingle();
  const me: Me | null = data
    ? { personId: data.id, familyId: data.family_id, role: data.role, name: data.display_name, timezone: data.timezone }
    : null;
  cached = { userId, me };
  return me;
}

/** For screens: null until it is known */
export function useMe() {
  const [me, setMe] = useState<Me | null>(cached?.me ?? null);
  useEffect(() => {
    let live = true;
    loadMe()
      .then((m) => live && setMe(m))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return me;
}

/** On this phone, the grandparent themself */
export const isGrandparent = (me: Me | null) => me?.role === 'senior';
