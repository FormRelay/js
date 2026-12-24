// Writes test-vectors/encryption.json: the blocks and statements that every
// FormRelay SDK checks itself against. The private keys in it are examples and
// protect nothing. Run it only when the format changes:
//   node scripts/test-vectors.mjs
import { writeFile } from "node:fs/promises";
import {
  CompactEncrypt,
  SignJWT,
  calculateJwkThumbprint,
  exportJWK,
  generateKeyPair,
  importJWK,
} from "jose";

const form = "01JGE2EFXTVRE000000000000A";
const team = "01JGE2EFXTTEAM00000000000A";

async function pair(alg) {
  const { publicKey, privateKey } = await generateKeyPair(alg, {
    crv: "P-256",
    extractable: true,
  });
  const publicJwk = await exportJWK(publicKey);

  return {
    kid: await calculateJwkThumbprint(publicJwk),
    public: publicJwk,
    private: await exportJWK(privateKey),
  };
}

async function sign(signer, claims) {
  return new SignJWT({ v: 1, team, ...claims })
    .setProtectedHeader({ alg: "ES256", typ: "formrelay-statement+jwt", jwk: signer.public })
    .sign(await importJWK(signer.private, "ES256"));
}

const oldSigner = await pair("ES256");
const signer = await pair("ES256");
const formKey = await pair("ECDH-ES");
const teamEncryptionKey = await pair("ECDH-ES");
const appKey = await pair("ECDH-ES");
const fields = { naam: "Zoë de Vries", kinderen: ["Bo", "Sam"], akkoord: true, opmerking: "👋" };

const json = new TextEncoder().encode(JSON.stringify({ v: 1, fields }));
const contents = new Uint8Array(512).fill(0x20);
contents.set(json);

const submission = await new CompactEncrypt(contents)
  .setProtectedHeader({
    alg: "ECDH-ES",
    enc: "A256GCM",
    typ: "formrelay-submission+jwe",
    form,
    kid: formKey.kid,
  })
  .encrypt(await importJWK(formKey.public, "ECDH-ES"));

// What an app gets from GET /forms/{form}/keys: the form's private key, locked
// to the app's own.
const formKeyCopy = await new CompactEncrypt(
  new TextEncoder().encode(JSON.stringify(formKey.private)),
)
  .setProtectedHeader({
    alg: "ECDH-ES",
    enc: "A256GCM",
    typ: "formrelay-key+jwe",
    form,
    kid: appKey.kid,
  })
  .encrypt(await importJWK(appKey.public, "ECDH-ES"));

await writeFile(
  new URL("../test-vectors/encryption.json", import.meta.url),
  `${JSON.stringify(
    {
      form,
      team,
      signing_keys: [oldSigner, signer],
      form_key: formKey,
      app_key: appKey,
      form_key_copy: { kid: formKey.kid, wrapped_key: formKeyCopy },
      statements: [
        await sign(oldSigner, {
          type: "team-key",
          signing_key: signer.kid,
          encryption_key: teamEncryptionKey.kid,
        }),
        await sign(signer, { type: "form-key", form, key: formKey.kid }),
      ],
      fields,
      submission,
    },
    null,
    2,
  )}\n`,
);
