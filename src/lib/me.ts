import AsyncStorage from '@react-native-async-storage/async-storage';
import type { PostgrestError } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';

import { supabase } from '@/lib/supabase';

/**
 * Who is using Hilo on this phone, in the family shown: a family member, or a grandparent.
 * Since December 2026 there is one app for everyone: a grandparent enters with their code and sees the
 * family's screens, so a few screens ask this to hide what makes no sense for them (calling themselves,
 * "nobody has called her for 3 days").
 *
 * A family member can be in several families (the father's and the mother's side, Familia plan): the family
 * shown is picked on Hoy and remembered on this phone. Each family has its own row in `people` for them, so
 * "my row" means the one in the family shown: use `loadMe()` / `myRow()`, never `.eq('user_id', …).limit(1)`.
 */
export type Me = {
  personId: string;
  familyId: string;
  familyName: string;
  /** 'senior' = a grandparent on their own phone */
  role: 'senior' | 'member';
  name: string;
  timezone: string;
};

const FAMILY_KEY = 'hilo:family';

let cached: { userId: string; me: Me } | null = null;
let familyChoice: string | null | undefined; // undefined: not read from the phone yet
const listeners = new Set<() => void>();

type Row = { id: string; family_id: string; role: 'senior' | 'member'; display_name: string; timezone: string; families: { name: string } | null };

/** This user's rows, one per family, oldest family first */
async function myRows(userId: string): Promise<Row[]> {
  const { data, error } = await supabase
    .from('people')
    .select('id, family_id, role, display_name, timezone, families(name)')
    .eq('user_id', userId)
    .order('created_at');
  if (error) throw error;
  return (data ?? []) as unknown as Row[];
}

/** This user's row in the family shown (null when signed out or offline). Kept until another family is picked. */
export async function loadMe(): Promise<Me | null> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const userId = session?.user.id;
  if (!userId) return null;
  if (cached?.userId === userId) return cached.me;
  if (familyChoice === undefined) familyChoice = await AsyncStorage.getItem(FAMILY_KEY).catch(() => null);
  const rows = await myRows(userId).catch(() => []);
  const row = rows.find((r) => r.family_id === familyChoice) ?? rows[0];
  if (!row) return null;
  const me: Me = {
    personId: row.id,
    familyId: row.family_id,
    familyName: row.families?.name ?? '',
    role: row.role,
    name: row.display_name,
    timezone: row.timezone,
  };
  cached = { userId, me };
  return me;
}

/** My row in the family shown, with these columns (null data when there is none) */
// The columns are a plain string, so the row is untyped like the rest of this app's queries
export async function myRow(columns: string): Promise<{ data: any; error: PostgrestError | null }> {
  const me = await loadMe();
  if (!me) return { data: null, error: null };
  return supabase.from('people').select(columns).eq('id', me.personId).maybeSingle();
}

/** The families this person is in as a family member, with their names (for the switcher on Hoy) */
export async function myFamilies(): Promise<{ id: string; name: string }[]> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return [];
  const rows = await myRows(session.user.id);
  return rows.filter((r) => r.role === 'member').map((r) => ({ id: r.family_id, name: r.families?.name ?? '' }));
}

/** Shows another family: every screen follows (and its grandparents) */
export async function chooseFamily(familyId: string) {
  familyChoice = familyId;
  cached = null;
  await AsyncStorage.setItem(FAMILY_KEY, familyId).catch(() => {});
  listeners.forEach((f) => f());
}

/** Called whenever another family is picked. Returns a function to stop. */
export function onFamilyChange(f: () => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

/** For screens: null until it is known; changes with the family */
export function useMe() {
  const [me, setMe] = useState<Me | null>(cached?.me ?? null);
  useEffect(() => {
    let live = true;
    const load = () =>
      loadMe()
        .then((m) => live && setMe(m))
        .catch(() => {});
    load();
    const stop = onFamilyChange(load);
    return () => {
      live = false;
      stop();
    };
  }, []);
  return me;
}

/** On this phone, the grandparent themself */
export const isGrandparent = (me: Me | null) => me?.role === 'senior';
