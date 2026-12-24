import {
  SignJWT,
  calculateJwkThumbprint,
  compactDecrypt,
  exportJWK,
  generateKeyPair,
  importJWK,
} from "jose";
import { describe, expect, test } from "vitest";
import vectors from "../../test-vectors/encryption.json";
import type { FormEncryption } from "../types";
import { lockFields } from "./index";

const [oldSigner, signer] = vectors.signing_keys;

function encryption(overrides: Partial<FormEncryption> = {}): FormEncryption {
  return {
    mode: "required",
    key: { ...vectors.form_key.public, kid: vectors.form_key.kid } as FormEncryption["key"],
    statements: vectors.statements,
    ...overrides,
  };
}

async function unlock(block: string) {
  const { plaintext, protectedHeader } = await compactDecrypt(
    block,
    await importJWK(vectors.form_key.private, "ECDH-ES"),
  );

  return { header: protectedHeader, text: new TextDecoder().decode(plaintext) };
}

async function sign(
  key: typeof signer,
  claims: Record<string, unknown>,
  typ = "formrelay-statement+jwt",
) {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "ES256", typ, jwk: key.public })
    .sign(await importJWK(key.private, "ES256"));
}

describe("lockFields", () => {
  test("locks the fields for the form's key", async () => {
    const { header, text } = await unlock(
      await lockFields(vectors.fields, vectors.form, encryption()),
    );

    expect(JSON.parse(text)).toEqual({ v: 1, fields: vectors.fields });
    expect(header).toMatchObject({
      alg: "ECDH-ES",
      enc: "A256GCM",
      typ: "formrelay-submission+jwe",
      form: vectors.form,
      kid: vectors.form_key.kid,
    });
    expect(Object.keys(header).sort()).toEqual(["alg", "enc", "epk", "form", "kid", "typ"]);
  });

  test("hides the length of the contents", async () => {
    const short = await lockFields({ a: "x" }, vectors.form, encryption());
    const long = await lockFields({ a: "x".repeat(400) }, vectors.form, encryption());

    expect(long.length).toBe(short.length);
  });

  test("still opens the published test vector", async () => {
    expect(JSON.parse((await unlock(vectors.submission)).text).fields).toEqual(vectors.fields);
  });

  test("refuses a form without a key", async () => {
    await expect(lockFields({}, vectors.form, null)).rejects.toThrow("did not provide");
    await expect(lockFields({}, vectors.form, encryption({ key: null }))).rejects.toThrow(
      "did not provide",
    );
  });
});

describe("a pinned key", () => {
  test.each([
    ["the team's current key", signer.kid],
    ["an earlier key of the team", oldSigner.kid],
    ["the form's own key", vectors.form_key.kid],
  ])("accepts %s", async (_, pin) => {
    await expect(lockFields({}, vectors.form, encryption(), pin)).resolves.toBeTypeOf("string");
  });

  test("refuses a key that nobody signed", async () => {
    await expect(
      lockFields({}, vectors.form, encryption({ statements: [] }), signer.kid),
    ).rejects.toThrow("does not match");
  });

  test("refuses a key that replaces the signed one", async () => {
    const { publicKey } = await generateKeyPair("ECDH-ES", { crv: "P-256" });
    const jwk = await exportJWK(publicKey);
    // Claiming the signed key's id does not help: the id is worked out here.
    const key = { ...jwk, kid: vectors.form_key.kid } as FormEncryption["key"];

    await expect(lockFields({}, vectors.form, encryption({ key }), signer.kid)).rejects.toThrow(
      "does not match",
    );
  });

  test("refuses a key signed for another form", async () => {
    await expect(
      lockFields({}, "01JGE2EFXTVRE000000000000B", encryption(), signer.kid),
    ).rejects.toThrow("does not match");
  });

  test("refuses statements by a key that the pin does not lead to", async () => {
    const pair = await generateKeyPair("ES256", { extractable: true });
    const stranger = {
      kid: await calculateJwkThumbprint(await exportJWK(pair.publicKey)),
      public: await exportJWK(pair.publicKey),
      private: await exportJWK(pair.privateKey),
    } as unknown as typeof signer;
    const statement = await sign(stranger, {
      v: 1,
      team: vectors.team,
      type: "form-key",
      form: vectors.form,
      key: vectors.form_key.kid,
    });

    await expect(
      lockFields({}, vectors.form, encryption({ statements: [statement] }), signer.kid),
    ).rejects.toThrow("does not match");

    // Its own key in the header, but the pinned key's name on it.
    const [, payload, signature] = statement.split(".");
    const forged = [vectors.statements[1].split(".")[0], payload, signature].join(".");

    await expect(
      lockFields({}, vectors.form, encryption({ statements: [forged] }), signer.kid),
    ).rejects.toThrow();
  });

  test("does not walk back from a newer pin to an older key", async () => {
    const byOldKey = await sign(oldSigner, {
      v: 1,
      team: vectors.team,
      type: "form-key",
      form: vectors.form,
      key: vectors.form_key.kid,
    });

    await expect(
      lockFields({}, vectors.form, encryption({ statements: [byOldKey] }), signer.kid),
    ).rejects.toThrow("does not match");
  });

  test("refuses another kind of signed message", async () => {
    const claims = {
      v: 1,
      team: vectors.team,
      type: "form-key",
      form: vectors.form,
      key: vectors.form_key.kid,
    };
    const lockWith = async (...statement: Parameters<typeof sign>) =>
      lockFields(
        {},
        vectors.form,
        encryption({ statements: [await sign(...statement)] }),
        signer.kid,
      );

    await expect(lockWith(signer, claims)).resolves.toBeTypeOf("string");
    await expect(lockWith(signer, claims, "JWT")).rejects.toThrow("does not match");
    await expect(lockWith(signer, { ...claims, type: "door" })).rejects.toThrow("does not match");
    await expect(lockWith(signer, { ...claims, v: 2 })).rejects.toThrow("does not match");
  });

  test("skips statements it does not know", async () => {
    const statements = [
      "nonsense",
      await sign(signer, { v: 2, team: vectors.team, type: "later" }, "formrelay-later+jwt"),
      ...vectors.statements,
    ];

    await expect(
      lockFields({}, vectors.form, encryption({ statements }), signer.kid),
    ).resolves.toBeTypeOf("string");
  });

  test("refuses a chain that moves to another team", async () => {
    const statements = [
      vectors.statements[0],
      await sign(signer, {
        v: 1,
        team: "another",
        type: "form-key",
        form: vectors.form,
        key: vectors.form_key.kid,
      }),
    ];

    await expect(
      lockFields({}, vectors.form, encryption({ statements }), oldSigner.kid),
    ).rejects.toThrow("does not match");
  });
});
