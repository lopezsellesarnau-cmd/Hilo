import { supabase } from '@/lib/supabase';

/**
 * The organisation's document vault, in the staff web (same design as the family's: src/lib/vault.ts and the
 * vault note Senior-App/11-documentos-cifrados-plan, here per organisation and per browser).
 * - The organisation key (32 random bytes) locks every document. It lives only in memory while the page is open.
 * - This browser's X25519 key pair is made once. Its private key is stored in IndexedDB locked with an
 *   AES-GCM key that the browser itself keeps as non-extractable: page scripts can use it but can't read it out.
 * - The server keeps the organisation key sealed for each approved browser, and locked with a recovery code
 *   (Argon2id) that the coordinator saves when the folder is made. Without a browser or the code, nobody can
 *   open the documents, Hilo included.
 */

type Sodium = typeof import('libsodium-wrappers-sumo');
let sodiumP: Promise<Sodium> | null = null;
/** libsodium (sumo, for Argon2id), loaded the first time documents are used */
export const sodium = () =>
  (sodiumP ??= import('libsodium-wrappers-sumo').then(async (m) => {
    const s = (m.default ?? m) as Sodium;
    await s.ready;
    return s;
  }));

export type OrgDevice = {
  id: string;
  userId: string;
  name: string;
  publicKey: string;
  approved: boolean;
  mine: boolean;
};
export type OrgVaultState =
  { kind: 'none' } | { kind: 'locked'; registered: boolean } | { kind: 'open'; devices: OrgDevice[] };

let orgKey: Uint8Array | null = null;
let orgKeyFor: string | null = null;
export const vaultKey = (org: string) => (orgKeyFor === org ? orgKey : null);

/** Signing out: the key and anything opened leave memory */
const forgetters = new Set<() => void>();
export const onForget = (fn: () => void) => forgetters.add(fn);
export function forgetVault() {
  orgKey = null;
  orgKeyFor = null;
  forgetters.forEach((fn) => fn());
}

// ── This browser's key pair, kept in IndexedDB ──────────────────────────────────────────────────────────

const DB = 'hilo-staff-vault';
const STORE = 'keys';

function idb<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(STORE, mode);
      const req = run(tx.objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => open.result.close();
    };
  });
}

type Stored = { wrapKey: CryptoKey; iv: Uint8Array; secret: ArrayBuffer; publicKey: string };

/** This browser's key pair, made the first time (one per signed-in account, so two staff never share one) */
async function myKeys(userId: string) {
  const s = await sodium();
  const id = `pair:${userId}`;
  const found = await idb<Stored | undefined>('readonly', (st) => st.get(id));
  if (found) {
    const sk = new Uint8Array(
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(found.iv) }, found.wrapKey, found.secret),
    );
    return { sk, pk: s.from_base64(found.publicKey), pkB64: found.publicKey };
  }
  const pair = s.crypto_box_keypair();
  const wrapKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const secret = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrapKey, new Uint8Array(pair.privateKey));
  const pkB64 = s.to_base64(pair.publicKey);
  await idb('readwrite', (st) => st.put({ wrapKey, iv, secret, publicKey: pkB64 } satisfies Stored, id));
  return { sk: pair.privateKey, pk: pair.publicKey, pkB64 };
}

/** "Ana · Chrome on Mac" */
function browserName(name: string) {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Firefox\//.test(ua)
      ? 'Firefox'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'Browser';
  const os = /Mac OS X/.test(ua)
    ? 'Mac'
    : /Windows/.test(ua)
      ? 'Windows'
      : /Android/.test(ua)
        ? 'Android'
        : /iPhone|iPad/.test(ua)
          ? 'iPhone'
          : /Linux/.test(ua)
            ? 'Linux'
            : '';
  return `${name || 'Staff'} · ${browser}${os ? ` on ${os}` : ''}`.slice(0, 80);
}

// ── The vault ───────────────────────────────────────────────────────────────────────────────────────────

/** Where this browser stands, and opens the vault in memory if it can */
export async function vaultState(org: string, userId: string): Promise<OrgVaultState> {
  const s = await sodium();
  const { data: vault, error } = await supabase.from('org_vault').select('org_id').eq('org_id', org).maybeSingle();
  if (error) throw error;
  if (!vault) return { kind: 'none' };
  const keys = await myKeys(userId);
  const [{ data: devices, error: e1 }, { data: wraps, error: e2 }] = await Promise.all([
    supabase.from('org_devices').select('id, user_id, name, public_key').eq('org_id', org).order('created_at'),
    supabase.from('org_key_wraps').select('device_id, wrapped_key').eq('org_id', org),
  ]);
  if (e1 || e2) throw e1 || e2;
  const sealed = new Map((wraps ?? []).map((w) => [w.device_id as string, w.wrapped_key as string]));
  const list: OrgDevice[] = (devices ?? []).map((d) => ({
    id: d.id,
    userId: d.user_id,
    name: d.name,
    publicKey: d.public_key,
    approved: sealed.has(d.id),
    mine: d.public_key === keys.pkB64,
  }));
  const mine = list.find((d) => d.mine);
  if (!mine || !mine.approved) return { kind: 'locked', registered: Boolean(mine) };
  orgKey = s.crypto_box_seal_open(s.from_base64(sealed.get(mine.id)!), keys.pk, keys.sk);
  orgKeyFor = org;
  return { kind: 'open', devices: list };
}

/** A recovery code: 6 groups of 4, no letters that look alike (I, L, O, U) */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const clean = (code: string) =>
  code
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');

async function codeKey(code: string, salt: Uint8Array) {
  const s = await sodium();
  return s.crypto_pwhash(
    s.crypto_secretbox_KEYBYTES,
    clean(code),
    salt,
    s.crypto_pwhash_OPSLIMIT_INTERACTIVE,
    s.crypto_pwhash_MEMLIMIT_INTERACTIVE,
    s.crypto_pwhash_ALG_DEFAULT,
  );
}

async function registerDevice(org: string, userId: string, name: string) {
  const keys = await myKeys(userId);
  const { data: found } = await supabase
    .from('org_devices')
    .select('id')
    .eq('org_id', org)
    .eq('public_key', keys.pkB64)
    .maybeSingle();
  if (found) return { id: found.id as string, keys };
  const { data, error } = await supabase
    .from('org_devices')
    .insert({ org_id: org, user_id: userId, public_key: keys.pkB64, name: browserName(name) })
    .select('id')
    .single();
  if (error) throw error;
  return { id: data.id as string, keys };
}

/** A coordinator makes the folder: a new key, sealed for this browser and locked with a recovery code (shown once) */
export async function createVault(org: string, userId: string, name: string): Promise<string> {
  const s = await sodium();
  const key = s.randombytes_buf(32);
  const chars = Array.from({ length: 24 }, () => ALPHABET[s.randombytes_uniform(ALPHABET.length)]);
  const code = Array.from({ length: 6 }, (_, i) => chars.slice(i * 4, i * 4 + 4).join('')).join('-');
  const salt = s.randombytes_buf(s.crypto_pwhash_SALTBYTES);
  const nonce = s.randombytes_buf(s.crypto_secretbox_NONCEBYTES);
  const locked = s.crypto_secretbox_easy(key, nonce, await codeKey(code, salt));
  const wrap = new Uint8Array(nonce.length + locked.length);
  wrap.set(nonce);
  wrap.set(locked, nonce.length);
  const { error } = await supabase
    .from('org_vault')
    .insert({ org_id: org, recovery_wrap: s.to_base64(wrap), recovery_salt: s.to_base64(salt), created_by: userId });
  if (error) throw error;
  const device = await registerDevice(org, userId, name);
  const { error: e2 } = await supabase.from('org_key_wraps').insert({
    device_id: device.id,
    org_id: org,
    wrapped_key: s.to_base64(s.crypto_box_seal(key, device.keys.pk)),
    approved_by: userId,
  });
  if (e2) throw e2;
  orgKey = key;
  orgKeyFor = org;
  return code;
}

/** This browser asks to be let in; a coordinator approves it on Team */
export async function askForAccess(org: string, userId: string, name: string) {
  await registerDevice(org, userId, name);
}

/** A coordinator lets a browser in: seals the organisation key for it */
export async function approveDevice(org: string, userId: string, device: OrgDevice) {
  const s = await sodium();
  const key = vaultKey(org);
  if (!key) throw new Error('vault closed');
  const { error } = await supabase.from('org_key_wraps').insert({
    device_id: device.id,
    org_id: org,
    wrapped_key: s.to_base64(s.crypto_box_seal(key, s.from_base64(device.publicKey))),
    approved_by: userId,
  });
  if (error) throw error;
}

/** A browser is lost or no longer used: it loses its sealed key */
export async function removeDevice(device: OrgDevice) {
  const { error } = await supabase.from('org_devices').delete().eq('id', device.id);
  if (error) throw error;
}

/** Opens the folder with the recovery code in this browser; false if the code is wrong */
export async function recoverWithCode(org: string, userId: string, name: string, code: string): Promise<boolean> {
  const s = await sodium();
  const { data: vault } = await supabase
    .from('org_vault')
    .select('recovery_wrap, recovery_salt')
    .eq('org_id', org)
    .single();
  if (!vault) return false;
  const wrap = s.from_base64(vault.recovery_wrap);
  let key: Uint8Array;
  try {
    key = s.crypto_secretbox_open_easy(
      wrap.slice(s.crypto_secretbox_NONCEBYTES),
      wrap.slice(0, s.crypto_secretbox_NONCEBYTES),
      await codeKey(code, s.from_base64(vault.recovery_salt)),
    );
  } catch {
    return false;
  }
  const device = await registerDevice(org, userId, name);
  await supabase.from('org_key_wraps').delete().eq('device_id', device.id);
  const { error } = await supabase.from('org_key_wraps').insert({
    device_id: device.id,
    org_id: org,
    wrapped_key: s.to_base64(s.crypto_box_seal(key, device.keys.pk)),
    approved_by: userId,
  });
  if (error) throw error;
  orgKey = key;
  orgKeyFor = org;
  return true;
}
