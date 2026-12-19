import { supabase } from '@/lib/supabase';

import { onForget, sodium, vaultKey } from './vault';

/**
 * A person's documents in the staff web, locked in this browser before they leave it (see vault.ts).
 * Each document has its own random key: the file and its meta (title, type, file name, who added it) are
 * locked with it, and the key is locked with the organisation key. The server sees size, date and whose it is.
 */

export type OrgDocument = {
  id: string;
  path: string;
  size: number;
  createdAt: string;
  createdBy: string | null;
  title: string;
  mime: string;
  name: string;
  by: string;
};

type Meta = { title: string; mime: string; name: string; by: string };

const BUCKET = 'org-docs';
/** Same as the bucket's limit */
export const MAX_BYTES = 25 * 1024 * 1024;

const opened = new Map<string, string>();
onForget(() => {
  opened.forEach((url) => URL.revokeObjectURL(url));
  opened.clear();
});

async function seal(data: Uint8Array, key: Uint8Array) {
  const s = await sodium();
  const nonce = s.randombytes_buf(s.crypto_secretbox_NONCEBYTES);
  const box = s.crypto_secretbox_easy(data, nonce, key);
  const out = new Uint8Array(nonce.length + box.length);
  out.set(nonce);
  out.set(box, nonce.length);
  return out;
}

async function unseal(data: Uint8Array, key: Uint8Array) {
  const s = await sodium();
  const n = s.crypto_secretbox_NONCEBYTES;
  return s.crypto_secretbox_open_easy(data.slice(n), data.slice(0, n), key);
}

function needKey(org: string) {
  const key = vaultKey(org);
  if (!key) throw new Error('vault closed');
  return key;
}

/** A title from a file name: "GP letter - March.pdf" → "GP letter - March" */
const titleOf = (name: string) =>
  name
    .replace(/\.[a-z0-9]{1,5}$/i, '')
    .replace(/[_]+/g, ' ')
    .trim()
    .slice(0, 80) || 'Document';

/** Locks the file in this browser, then uploads it. Its id, or throws. */
export async function addDocument(org: string, person: string, by: string, file: File): Promise<string> {
  if (file.size > MAX_BYTES) throw new Error('too big');
  const s = await sodium();
  const orgKey = needKey(org);
  const docKey = s.randombytes_buf(s.crypto_secretbox_KEYBYTES);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const locked = await seal(bytes, docKey);
  const path = `${org}/${crypto.randomUUID()}`;
  const up = await supabase.storage
    .from(BUCKET)
    .upload(path, new Blob([new Uint8Array(locked)], { type: 'application/octet-stream' }), {
      contentType: 'application/octet-stream',
    });
  if (up.error) throw up.error;
  const meta: Meta = { title: titleOf(file.name), mime: file.type || 'application/octet-stream', name: file.name, by };
  const { data: auth } = await supabase.auth.getUser();
  const { data, error } = await supabase
    .from('org_documents')
    .insert({
      org_id: org,
      person_id: person,
      path,
      size: file.size,
      key_wrap: s.to_base64(await seal(docKey, orgKey)),
      meta: s.to_base64(await seal(s.from_string(JSON.stringify(meta)), docKey)),
      created_by: auth.user?.id,
    })
    .select('id')
    .single();
  if (error) {
    await supabase.storage.from(BUCKET).remove([path]);
    throw error;
  }
  return data.id as string;
}

/** A person's documents, newest first, with their meta opened in this browser */
export async function listDocuments(org: string, person: string): Promise<OrgDocument[]> {
  const s = await sodium();
  const orgKey = needKey(org);
  const { data, error } = await supabase
    .from('org_documents')
    .select('id, path, size, key_wrap, meta, created_by, created_at')
    .eq('person_id', person)
    .order('created_at', { ascending: false });
  if (error) throw error;
  const out: OrgDocument[] = [];
  for (const d of data ?? []) {
    try {
      const docKey = await unseal(s.from_base64(d.key_wrap), orgKey);
      const meta = JSON.parse(s.to_string(await unseal(s.from_base64(d.meta), docKey))) as Meta;
      out.push({ id: d.id, path: d.path, size: d.size, createdAt: d.created_at, createdBy: d.created_by, ...meta });
    } catch {
      // A document locked with another key (it shouldn't happen): left out rather than breaking the list
    }
  }
  return out;
}

/** Downloads, unlocks in memory and opens it in a new tab (a PDF or image shows; other files download) */
export async function openDocument(org: string, doc: OrgDocument) {
  // Open the tab first, while the click still counts as the user's, then fill it
  const tab = window.open('', '_blank');
  try {
    let url = opened.get(doc.id);
    if (!url) {
      const s = await sodium();
      const { data: row, error } = await supabase.from('org_documents').select('key_wrap').eq('id', doc.id).single();
      if (error) throw error;
      const docKey = await unseal(s.from_base64(row.key_wrap), needKey(org));
      const file = await supabase.storage.from(BUCKET).download(doc.path);
      if (file.error) throw file.error;
      const bytes = await unseal(new Uint8Array(await file.data.arrayBuffer()), docKey);
      url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: doc.mime }));
      opened.set(doc.id, url);
    }
    if (tab) tab.location.href = url;
    else window.location.assign(url);
  } catch (e) {
    tab?.close();
    throw e;
  }
}

export async function deleteDocument(doc: OrgDocument) {
  const { error } = await supabase.from('org_documents').delete().eq('id', doc.id);
  if (error) throw error;
  await supabase.storage.from(BUCKET).remove([doc.path]);
  const url = opened.get(doc.id);
  if (url) URL.revokeObjectURL(url);
  opened.delete(doc.id);
}
