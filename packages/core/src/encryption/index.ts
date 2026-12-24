import {
  CompactEncrypt,
  EmbeddedJWK,
  calculateJwkThumbprint,
  decodeProtectedHeader,
  importJWK,
  jwtVerify,
} from "jose";
import type { JWK } from "jose";
import type { FormEncryption } from "../types";

/**
 * Contents are padded with spaces to a multiple of this, so the length of a
 * submission says little about what is in it.
 */
const PADDING_BYTES = 512;

/**
 * Lock the fields so that only the form's team can read them.
 *
 * With a pin, first proves that the key belongs to that team: whoever serves
 * the schema could otherwise hand out a key of their own.
 */
export async function lockFields(
  fields: Record<string, unknown>,
  formId: string,
  encryption: FormEncryption | null | undefined,
  pin?: string,
): Promise<string> {
  if (!encryption?.key) {
    throw new Error("The form did not provide an encryption key.");
  }

  const { x, y } = encryption.key;
  const jwk: JWK = { kty: "EC", crv: "P-256", x, y };
  const kid = await calculateJwkThumbprint(jwk);

  if (pin && !(await isSignedBy(pin, kid, formId, encryption.statements ?? []))) {
    throw new Error("The form's encryption key does not match the pinned key.");
  }

  return new CompactEncrypt(pad(JSON.stringify({ v: 1, fields })))
    .setProtectedHeader({
      alg: "ECDH-ES",
      enc: "A256GCM",
      typ: "formrelay-submission+jwe",
      form: formId,
      kid,
    })
    .encrypt(await importJWK(jwk, "ECDH-ES"));
}

/**
 * Follow the statements from the pinned key to this form key. A team signs
 * its next signing key with the current one, so an old pin keeps working.
 * Statements of keys from before the pin are skipped, not trusted.
 */
async function isSignedBy(
  pin: string,
  kid: string,
  formId: string,
  statements: string[],
): Promise<boolean> {
  if (kid === pin) return true;

  let trusted = pin;

  for (const statement of statements) {
    const signer = decodeProtectedHeader(statement).jwk;
    if (!signer || (await calculateJwkThumbprint(signer)) !== trusted) continue;

    const { payload } = await jwtVerify(statement, EmbeddedJWK, {
      algorithms: ["ES256"],
      typ: "formrelay-statement+jwt",
    });

    if (payload.type === "team-key" && typeof payload.signing_key === "string") {
      trusted = payload.signing_key;
    } else if (payload.type === "form-key" && payload.form === formId && payload.key === kid) {
      return true;
    }
  }

  return false;
}

function pad(json: string): Uint8Array {
  const bytes = new TextEncoder().encode(json);
  const padded = new Uint8Array(Math.ceil(bytes.length / PADDING_BYTES) * PADDING_BYTES).fill(0x20);
  padded.set(bytes);
  return padded;
}
