import { CompactEncrypt, EmbeddedJWK, calculateJwkThumbprint, importJWK, jwtVerify } from "jose";
import type { JWK, JWTPayload } from "jose";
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

  return new CompactEncrypt(pad(JSON.stringify({ v: 1, fields }, refuseFiles)))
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
 * its next signing key with the current one, so an old pin keeps working. The
 * server sends them in that order, the form key's last. What the trusted key
 * did not sign, or what this version does not know, is skipped, not trusted.
 */
async function isSignedBy(
  pin: string,
  kid: string,
  formId: string,
  statements: string[],
): Promise<boolean> {
  if (kid === pin) return true;

  let trusted = pin;
  let team: unknown;

  for (const statement of statements) {
    const claims = await readStatement(statement, trusted);
    if (!claims || (team !== undefined && claims.team !== team)) continue;

    team = claims.team;

    if (claims.type === "team-key" && typeof claims.signing_key === "string") {
      trusted = claims.signing_key;
    } else if (claims.type === "form-key" && claims.form === formId && claims.key === kid) {
      return true;
    }
  }

  return false;
}

/** What the statement says, or null unless this key signed it. */
async function readStatement(statement: string, signer: string): Promise<JWTPayload | null> {
  try {
    const { payload, protectedHeader } = await jwtVerify(statement, EmbeddedJWK, {
      algorithms: ["ES256"],
      typ: "formrelay-statement+jwt",
    });
    const isTrusted = (await calculateJwkThumbprint(protectedHeader.jwk as JWK)) === signer;

    return isTrusted && payload.v === 1 && typeof payload.team === "string" ? payload : null;
  } catch {
    return null;
  }
}

/** What JSON makes of it, so that the names to lock are the names that are sent. */
export function toPlain(data: Record<string, unknown>): Record<string, unknown> {
  return JSON.parse(JSON.stringify(data, refuseFiles)) as Record<string, unknown>;
}

/** JSON would turn these into {}, and nobody would know what got lost. */
function refuseFiles(_: string, value: unknown): unknown {
  if (value instanceof Blob) {
    throw new Error("Files cannot be sent with an encrypted form.");
  }

  if (value instanceof FormData) {
    throw new Error("Pass the fields as an object: FormData cannot be encrypted.");
  }

  return value;
}

function pad(json: string): Uint8Array {
  const bytes = new TextEncoder().encode(json);
  const padded = new Uint8Array(Math.ceil(bytes.length / PADDING_BYTES) * PADDING_BYTES).fill(0x20);
  padded.set(bytes);
  return padded;
}
