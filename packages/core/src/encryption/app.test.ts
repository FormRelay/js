import "fake-indexeddb/auto";
import { CompactEncrypt, importJWK } from "jose";
import { describe, expect, test } from "vitest";
import vectors from "../../test-vectors/encryption.json";
import { MissingKeyError, createAppKey, getAppKey, openSubmission } from "./app";
import { lockFields } from "./index";

const submission = { form_id: vectors.form, encrypted_payload: vectors.submission };
const formKeys = [{ kid: "an-older-key", wrapped_key: "" }, vectors.form_key_copy];

async function appKey() {
  return { privateKey: (await importJWK(vectors.app_key.private, "ECDH-ES")) as CryptoKey };
}

async function lock(content: unknown, to: typeof vectors.app_key, typ: string) {
  return new CompactEncrypt(new TextEncoder().encode(JSON.stringify(content)))
    .setProtectedHeader({ alg: "ECDH-ES", enc: "A256GCM", typ, form: vectors.form, kid: to.kid })
    .encrypt(await importJWK(to.public, "ECDH-ES"));
}

describe("openSubmission", () => {
  test("opens the published test vector", async () => {
    expect(await openSubmission(submission, formKeys, await appKey())).toEqual(vectors.fields);
  });

  test("opens what this package locks, with a key made here", async () => {
    const app = await createAppKey();
    const wrapped_key = await lock(
      vectors.form_key.private,
      { kid: app.id, public: app.publicKey } as typeof vectors.app_key,
      "formrelay-key+jwe",
    );
    const key = { ...vectors.form_key.public, kid: vectors.form_key.kid } as never;
    const block = await lockFields({ naam: "Bo" }, vectors.form, { mode: "required", key });

    expect(
      await openSubmission(
        { form_id: vectors.form, encrypted_payload: block },
        [{ kid: vectors.form_key.kid, wrapped_key }],
        app,
      ),
    ).toEqual({ naam: "Bo" });
  });

  test("says so when the app was not given the key", async () => {
    await expect(openSubmission(submission, [], await appKey())).rejects.toThrow(MissingKeyError);
  });

  test("refuses the key of another app", async () => {
    await expect(openSubmission(submission, formKeys, await createAppKey())).rejects.toThrow();
  });

  test("refuses a submission or a key that belongs to another form", async () => {
    await expect(
      openSubmission({ ...submission, form_id: "another" }, formKeys, await appKey()),
    ).rejects.toThrow("not for this form");
  });

  test("never shows a locked key as if it were a submission", async () => {
    const block = await lock({ v: 1, fields: {} }, vectors.form_key, "formrelay-key+jwe");

    await expect(
      openSubmission({ ...submission, encrypted_payload: block }, formKeys, await appKey()),
    ).rejects.toThrow("not for this form");
  });

  test("refuses contents of a later version", async () => {
    const block = await lock({ v: 2, fields: {} }, vectors.form_key, "formrelay-submission+jwe");

    await expect(
      openSubmission({ ...submission, encrypted_payload: block }, formKeys, await appKey()),
    ).rejects.toThrow("can't read");
  });
});

describe("getAppKey", () => {
  test("keeps one key per name, that cannot be read", async () => {
    const key = await getAppKey("bo");

    expect((await getAppKey("bo")).id).toBe(key.id);
    expect((await getAppKey("sam")).id).not.toBe(key.id);
    expect(key.publicKey).not.toHaveProperty("d");
    await expect(crypto.subtle.exportKey("jwk", key.privateKey)).rejects.toThrow();
  });

  test("gives two tabs that start together the same key", async () => {
    const [one, other] = await Promise.all([getAppKey("tabs"), getAppKey("tabs")]);

    expect(one.id).toBe(other.id);
  });
});
