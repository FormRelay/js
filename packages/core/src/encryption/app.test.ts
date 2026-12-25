import "fake-indexeddb/auto";
import { CompactEncrypt, calculateJwkThumbprint, importJWK } from "jose";
import { describe, expect, test, vi } from "vitest";
import vectors from "../../test-vectors/encryption.json";
import { MissingKeyError, createAppKey, forgetAppKey, getAppKey, openSubmission } from "./app";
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

  test("takes nothing from what is next to the block", async () => {
    const partly = { ...submission, data: { naam: "forged" }, additional_data: { iban: "forged" } };

    expect(await openSubmission(partly, formKeys, await appKey())).toEqual(vectors.fields);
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

  test.each([
    ["fields that are a list", [], "can't read"],
    [
      "more fields than a form has",
      Object.fromEntries(Array.from({ length: 1001 }, (_, i) => [i, ""])),
      "more than a form can",
    ],
    ["fields nested too deep", { a: JSON.parse("[".repeat(20) + "]".repeat(20)) }, "more than"],
  ])("refuses %s", async (_, fields, message) => {
    const block = await lock({ v: 1, fields }, vectors.form_key, "formrelay-submission+jwe");

    await expect(
      openSubmission({ ...submission, encrypted_payload: block }, formKeys, await appKey()),
    ).rejects.toThrow(message);
  });

  test("refuses a block that is not locked the way FormRelay does", async () => {
    const block = await new CompactEncrypt(new TextEncoder().encode('{"v":1,"fields":{}}'))
      .setProtectedHeader({
        alg: "ECDH-ES+A256KW",
        enc: "A256GCM",
        typ: "formrelay-submission+jwe",
        form: vectors.form,
        kid: vectors.form_key.kid,
      })
      .encrypt(await importJWK(vectors.form_key.public, "ECDH-ES+A256KW"));

    await expect(
      openSubmission({ ...submission, encrypted_payload: block }, formKeys, await appKey()),
    ).rejects.toThrow("not allowed");
  });

  test("says so when the submission is not encrypted", async () => {
    await expect(
      openSubmission({ ...submission, encrypted_payload: null }, formKeys, await appKey()),
    ).rejects.toThrow("not encrypted");
  });
});

describe("getAppKey", () => {
  test("keeps one key per name, that cannot be read", async () => {
    const key = await getAppKey("bo");

    expect((await getAppKey("bo")).id).toBe(key.id);
    expect((await getAppKey("sam")).id).not.toBe(key.id);
    expect(key.id).toBe(await calculateJwkThumbprint(key.publicKey));
    expect(key.publicKey).not.toHaveProperty("d");
    await expect(crypto.subtle.exportKey("jwk", key.privateKey)).rejects.toThrow();
  });

  test("gives two tabs that start together the same key", async () => {
    const [one, other] = await Promise.all([getAppKey("tabs"), getAppKey("tabs")]);

    expect(one.id).toBe(other.id);
  });

  test("makes a new key once this one is forgotten", async () => {
    const key = await getAppKey("removed");
    await forgetAppKey("removed");

    expect((await getAppKey("removed")).id).not.toBe(key.id);
  });

  test("asks the browser to keep the key, once per page load", async () => {
    const persist = vi.fn().mockResolvedValue(false);
    vi.stubGlobal("navigator", { storage: { persist } });
    await getAppKey("kept");
    await getAppKey("kept");
    vi.unstubAllGlobals();

    expect(persist).toHaveBeenCalledTimes(1);
  });
});
