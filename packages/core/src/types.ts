export type JsonSchema = Record<string, unknown>;

export interface FormSchema {
  id: string;
  name: string;
  isActive: boolean;
  columns: number;
  fields: FormField[];
  validationSchema: JsonSchema;
  honeypotField: string | null;
  botProtection: BotProtection | null;
  encryption?: FormEncryption | null;
  submitUrl: string;
}

/** Set when the form takes submissions that are locked in the browser. */
export interface FormEncryption {
  /** With `fields`, only the fields that `fields` names are not also sent unencrypted. */
  mode: "optional" | "required" | "fields";
  fields?: string[] | null;
  key: EncryptionKey | null;
  /** Signed statements that lead from the team's signing keys to `key`. */
  statements?: string[];
}

/** A public P-256 key (JWK). `kid` is its RFC 7638 thumbprint. */
export interface EncryptionKey {
  kid: string;
  kty: "EC";
  crv: "P-256";
  x: string;
  y: string;
}

export interface FormField {
  name: string;
  label: string;
  type: string;
  isRequired: boolean;
  htmlInputType: string;
  options: FieldOption[] | null;
  helpText: string | null;
  order: number;
  columnSpan: number;
}

export interface FieldOption {
  label: string;
  value: string;
}

export interface BotProtection {
  type: "turnstile" | "recaptcha_v2" | "recaptcha_v3";
  siteKey: string;
}

export interface SubmitOptions {
  botToken?: string;
}
