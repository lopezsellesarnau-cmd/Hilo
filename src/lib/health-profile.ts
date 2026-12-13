import {
  crypto_secretbox_easy,
  crypto_secretbox_NONCEBYTES,
  crypto_secretbox_open_easy,
  from_base64,
  randombytes_buf,
  to_base64,
  to_string,
} from 'react-native-libsodium';

import { lang } from '@/i18n';
import { suggestions, type Finding, type FindLang } from '@/lib/doc-findings';
import { listDocuments } from '@/lib/documents';
import { loadMe } from '@/lib/me';
import { supabase } from '@/lib/supabase';
import { vaultKey, vaultState } from '@/lib/vault';

/**
 * A grandparent's health profile (1.4, vault Senior-App/20): locked on this phone with the family key, like the
 * documents. Table health_profiles (migration 20261212120000). Members only; the grandparent's phone has no key.
 */

export type Contact = { name: string; phone: string };
export type HealthProfile = {
  /** YYYY-MM-DD, or null when nobody wrote it down */
  birthDate: string | null;
  allergies: string[];
  conditions: string[];
  operations: string[];
  bloodType: string | null;
  doctor: Contact;
  emergency: Contact;
  /** What the family said No to among Hilo's suggestions from the documents ("condition:diabetes") */
  dismissed: string[];
};

export const emptyProfile = (): HealthProfile => ({
  birthDate: null,
  allergies: [],
  conditions: [],
  operations: [],
  bloodType: null,
  doctor: { name: '', phone: '' },
  emergency: { name: '', phone: '' },
  dismissed: [],
});

/** Their age today, from YYYY-MM-DD */
export function ageOf(birthDate: string) {
  const [y, m, d] = birthDate.split('-').map(Number);
  const now = new Date();
  return now.getFullYear() - y - (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d) ? 1 : 0);
}

/** Hilo's suggestions from the documents for this profile (the folder is open when the profile is) */
export async function profileSuggestions(profile: HealthProfile): Promise<Finding[]> {
  const docs = await listDocuments().catch(() => []);
  return suggestions(docs.map((d) => ({ id: d.id, title: d.meta.title, text: d.meta.text })), profile, lang as FindLang);
}

/** null: this phone can't open the family's folder (not let in yet), so it can't read the profile */
async function familyKey() {
  if (vaultKey()) return vaultKey();
  const state = await vaultState().catch(() => null);
  return state?.kind === 'open' ? vaultKey() : null;
}

/** 'locked': the folder isn't open on this phone. A grandparent with nothing saved yet: an empty profile */
export async function loadProfile(personId: string): Promise<HealthProfile | 'locked'> {
  const key = await familyKey();
  if (!key) return 'locked';
  const { data, error } = await supabase.from('health_profiles').select('data').eq('person_id', personId).maybeSingle();
  if (error) throw error;
  if (!data) return emptyProfile();
  const box = from_base64(data.data);
  const json = to_string(crypto_secretbox_open_easy(box.slice(crypto_secretbox_NONCEBYTES), box.slice(0, crypto_secretbox_NONCEBYTES), key));
  return { ...emptyProfile(), ...(JSON.parse(json) as Partial<HealthProfile>) };
}

export async function saveProfile(personId: string, familyId: string, profile: HealthProfile) {
  const key = await familyKey();
  if (!key) throw new Error('vault closed');
  const nonce = randombytes_buf(crypto_secretbox_NONCEBYTES);
  const box = crypto_secretbox_easy(new TextEncoder().encode(JSON.stringify(profile)), nonce, key);
  const out = new Uint8Array(nonce.length + box.length);
  out.set(nonce);
  out.set(box, nonce.length);
  const me = await loadMe();
  const change = { data: to_base64(out), updated_by: me?.personId ?? null, updated_at: new Date().toISOString() };
  // Not upsert: its ON CONFLICT UPDATE needs update rights on person_id and family_id, which members don't have
  const { data: updated, error } = await supabase.from('health_profiles').update(change).eq('person_id', personId).select('person_id');
  if (error) throw error;
  if (updated?.length) return;
  const { error: e2 } = await supabase.from('health_profiles').insert({ person_id: personId, family_id: familyId, ...change });
  if (e2) {
    if (__DEV__) console.warn('saveProfile', e2);
    throw e2;
  }
}
