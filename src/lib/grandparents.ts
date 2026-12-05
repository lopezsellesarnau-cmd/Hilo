import AsyncStorage from '@react-native-async-storage/async-storage';
import type { PostgrestError } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';

import { loadMe, onFamilyChange } from '@/lib/me';
import { supabase } from '@/lib/supabase';

/**
 * Which grandparent the screens are about. A family can have several (both grandparents of one side), and
 * since December 2026 every family screen (Hoy, Salud, Fotos, Libro, pills, weight, visits, call) shows one
 * of them at a time: the row of faces at the top of Hoy picks it, and the choice is remembered on this phone.
 *
 * Before this, screens asked for "the senior" with `.eq('role', 'senior').limit(1)`: with two grandparents
 * (or two families) that picked one at random. Use `seniorId()` / `selectedSenior()` instead.
 */

const KEY = 'hilo:grandparent';

/** One family side: up to two grandparents. More sides are more families (the Family plan). */
export const MAX_GRANDPARENTS = 2;

export type Grandparent = { id: string; familyId: string; name: string; userId: string | null; shape: string | null };

let chosen: string | null = null;
let loaded = false;
const listeners = new Set<(id: string | null) => void>();

/** The grandparents in this user's family, oldest first (the order they were added) */
export async function listGrandparents(familyId?: string): Promise<Grandparent[]> {
  const me = await loadMe();
  const fid = familyId ?? me?.familyId;
  if (!fid) return [];
  const { data, error } = await supabase
    .from('people')
    .select('id, family_id, display_name, user_id, bot_shape')
    .eq('family_id', fid)
    .eq('role', 'senior')
    .order('created_at');
  if (error) throw error;
  return (data ?? []).map((p) => ({ id: p.id, familyId: p.family_id, name: p.display_name, userId: p.user_id, shape: p.bot_shape }));
}

/**
 * The grandparent the screens show: on a grandparent's own phone, themself; otherwise the one picked on Hoy
 * (if it's still in the family), or the first one. Null when the family has none yet.
 */
export async function seniorId(): Promise<string | null> {
  const me = await loadMe();
  if (me?.role === 'senior') return me.personId;
  if (!loaded) {
    chosen = await AsyncStorage.getItem(KEY).catch(() => null);
    loaded = true;
  }
  const all = await listGrandparents().catch(() => null);
  // offline: the saved one, so the screens can say they couldn't load instead of showing nobody
  if (!all) return chosen;
  if (chosen && all.some((g) => g.id === chosen)) return chosen;
  return all[0]?.id ?? null;
}

/** The selected grandparent's row with these columns (same shape as the old `.limit(1).maybeSingle()`) */
// The columns are a plain string, so the row is untyped like the rest of this app's queries
export async function selectedSenior(columns: string): Promise<{ data: any; error: PostgrestError | null }> {
  const id = await seniorId();
  if (!id) return { data: null, error: null };
  return supabase.from('people').select(columns).eq('id', id).maybeSingle();
}

/** Picks the grandparent the screens show, and tells the screens that are open */
export async function chooseGrandparent(id: string) {
  chosen = id;
  loaded = true;
  await AsyncStorage.setItem(KEY, id).catch(() => {});
  listeners.forEach((f) => f(id));
}

// Another family shown: its grandparents (the screens listening reload as if one was picked)
onFamilyChange(() => listeners.forEach((f) => f(null)));

/** Called with the new grandparent's id whenever another one is picked. Returns a function to stop. */
export function onGrandparentChange(f: (id: string | null) => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

/** For screens: the family's grandparents and the one shown, kept up to date */
export function useGrandparents() {
  const [state, setState] = useState<{ list: Grandparent[]; selected: string | null }>({ list: [], selected: null });
  useEffect(() => {
    let live = true;
    const load = () =>
      Promise.all([listGrandparents(), seniorId()])
        .then(([list, selected]) => live && setState({ list, selected }))
        .catch(() => {});
    load();
    const stop = onGrandparentChange(load);
    return () => {
      live = false;
      stop();
    };
  }, []);
  return state;
}
