import {
  calculateJwkThumbprint,
  compactDecrypt,
  decodeProtectedHeader,
  exportJWK,
  generateKeyPair,
  importJWK,
} from "jose";
import type { JWK } from "jose";

/**
 * The key that a team in FormRelay lets open the submissions of some of its
 * forms.
 */
export interface AppKey {
  /** What FormRelay calls this key: the `app` in `GET /api/v1/forms/{form}/keys`. */
  id: string;
  /** What the team enters where it connects the app. */
  publicKey: JWK;
  /** Works, but can't be read, not even by your own page. */
  privateKey: CryptoKey;
}

/** One of the form's keys, as `GET /api/v1/forms/{form}/keys` returns it. */
export interface LockedFormKey {
  kid: string;
  wrapped_key: string;
}

/** A submission, as `GET /api/v1/forms/{form}/submissions` returns it. */
export interface LockedSubmission {
  form_id: string;
  /** Null when it is not encrypted. */
  encrypted_payload: string | null;
}

/** What a form can hold is far below this. More is made to break your page. */
const maxFields = 1000;
const maxDepth = 10;

/**
 * The team did not give this app the key that the submission is locked with.
 */
export class MissingKeyError extends Error {
  constructor() {
    super("This app has no key for the submission.");
    this.name = "MissingKeyError";
  }
}

/** Make a key for an app. In a browser, `getAppKey()` also keeps it. */
export async function createAppKey(): Promise<AppKey> {
  const pair = await generateKeyPair("ECDH-ES", { crv: "P-256" });
  const publicKey = await exportJWK(pair.publicKey);

  return {
    id: await calculateJwkThumbprint(publicKey),
    publicKey,
    privateKey: pair.privateKey,
  };
}

let askedToPersist: Promise<unknown> | undefined;

/**
 * This browser's own key, made the first time and kept in IndexedDB. Give
 * people who share a browser a `name` each.
 *
 * Clearing the site's data removes it. The team then connects the new one:
 * the submissions are not lost.
 */
export async function getAppKey(name = "default"): Promise<AppKey> {
  // Else the browser may clear it when space runs out. Asked on every page
  // load, as a browser can refuse a site that is still new to it.
  askedToPersist ??= navigator.storage?.persist?.().catch(() => undefined);

  const saved = await withStore<AppKey | undefined>("readonly", (store) => store.get(name));
  if (saved) return saved;

  const created = await createAppKey();

  try {
    await withStore("readwrite", (store) => store.add(created, name));
  } catch (error) {
    // Another tab was first.
    const first = await withStore<AppKey | undefined>("readonly", (store) => store.get(name));
    if (first) return first;
    throw error;
  }

  return created;
}

/**
 * Forget this browser's key for good. The next `getAppKey()` makes a new one.
 * You need that after the team removed the app: FormRelay does not take a
 * removed key again.
 *
 * Not after the team started over with new keys. Connect the same key again
 * then, as it may be the only one left that opens the older submissions.
 */
export async function forgetAppKey(name = "default"): Promise<void> {
  await withStore("readwrite", (store) => store.delete(name));
}

/**
 * The fields as the visitor sent them. FormRelay could not check them, so
 * treat them as input from a stranger. These are all fields, also when the
 * form encrypts only some: nothing else in the submission is looked at.
 *
 * Throws a `MissingKeyError` without the key, and another error when nobody
 * can open it. Anyone can send your form such a submission, so catch errors
 * for each one.
 */
export async function openSubmission(
  { form_id: form, encrypted_payload: block }: LockedSubmission,
  formKeys: LockedFormKey[],
  { privateKey }: Pick<AppKey, "privateKey">,
): Promise<Record<string, unknown>> {
  if (block === null) {
    throw new Error("This submission is not encrypted: its fields are in `data`.");
  }

  const { kid } = decodeProtectedHeader(block);
  const formKey = formKeys.find((key) => key.kid === kid);

  if (!formKey) {
    throw new MissingKeyError();
  }

  const jwk = await unlock(formKey.wrapped_key, privateKey, "formrelay-key+jwe", form);
  const key = (await importJWK(jwk as JWK, "ECDH-ES")) as CryptoKey;
  const { v, fields } = await unlock(block, key, "formrelay-submission+jwe", form);

  if (v !== 1 || typeof fields !== "object" || fields === null || Array.isArray(fields)) {
    throw new Error("This version can't read the submission.");
  }

  if (Object.keys(fields).length > maxFields || isTooDeep(fields)) {
    throw new Error("This submission holds more than a form can.");
  }

  return fields as Record<string, unknown>;
}

function isTooDeep(value: unknown): boolean {
  let level = [value];

  for (let depth = 0; depth < maxDepth; depth++) {
    level = level.flatMap((item) =>
      typeof item === "object" && item !== null ? Object.values(item) : [],
    );
  }

  return level.length > 0;
}

/**
 * Throws unless the block is of this kind and for this form, so one can't
 * pass for another.
 */
async function unlock(
  block: string,
  key: CryptoKey,
  typ: string,
  form: string,
): Promise<Record<string, unknown>> {
  const { plaintext, protectedHeader } = await compactDecrypt(block, key, {
    keyManagementAlgorithms: ["ECDH-ES"],
    contentEncryptionAlgorithms: ["A256GCM"],
  });

  if (protectedHeader.typ !== typ || protectedHeader.form !== form) {
    throw new Error("This block is not for this form.");
  }

  return JSON.parse(new TextDecoder().decode(plaintext)) as Record<string, unknown>;
}

async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest,
): Promise<T> {
  const opening = indexedDB.open("formrelay-app-keys", 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore("keys");
  const database = await settle<IDBDatabase>(opening);

  try {
    const transaction = database.transaction("keys", mode);
    const committed = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
    const [result] = await Promise.all([
      settle<T>(run(transaction.objectStore("keys"))),
      committed,
    ]);

    return result;
  } finally {
    database.close();
  }
}

function settle<T>(request: IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result as T);
    request.onerror = () => reject(request.error);
  });
}
