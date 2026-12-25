import type { HttpAdapter, RequestOptions } from "./http/types";
import type { BotProtection, FormEncryption, FormSchema, SubmitOptions } from "./types";
import type { SubmitConfig, SubmitResult } from "./submit";
import { createFetchAdapter } from "./http/fetch";
import { createSchemaFetcher } from "./schema";
import { submitForm } from "./submit";
import { EncryptionError, honeypotError } from "./errors";
import { API_BASE_URL } from "./constants";

export interface FormClientOptions {
  publicKey?: string;
  httpClient?: HttpAdapter;
  botProtection?: BotProtection;
  honeypotField?: string;
  /** How long a request may take, in milliseconds. 30 seconds unless you set it, and 0 for no limit. */
  timeout?: number;
  /**
   * The fingerprint of your team's key, from the form's setup page. With it,
   * the key has to be signed by your team, and no field is sent unencrypted
   * but those in `unencryptedFields`.
   */
  encryptionPin?: string;
  /**
   * With a pin, the names of the fields that may be sent unencrypted, for a
   * form that encrypts only some. Don't take the names or labels of the inputs
   * from the schema then: a server that lies could swap them.
   */
  unencryptedFields?: string[];
}

export interface FormClient {
  getSchema(): Promise<FormSchema>;
  submit(data: Record<string, unknown>, options?: SubmitOptions): Promise<SubmitResult>;
}

/** Without a limit in browsers that have no `AbortSignal.timeout`, such as Safari 15. */
function withTimeout(adapter: HttpAdapter, timeout = 30_000): HttpAdapter {
  const limited = (options: RequestOptions) =>
    timeout ? { ...options, signal: AbortSignal.timeout?.(timeout) } : options;

  return {
    get: (url, options) => adapter.get(url, limited(options)),
    post: (url, body, options) => adapter.post(url, body, limited(options)),
  };
}

export function createForm(formId: string, options: FormClientOptions = {}): FormClient {
  const httpClient = withTimeout(options.httpClient ?? createFetchAdapter(), options.timeout);
  const pin = options.encryptionPin;

  const fetchSchema = options.publicKey
    ? createSchemaFetcher(formId, API_BASE_URL, options.publicKey, httpClient)
    : null;

  // An empty one must not mean "no pin". One that is undefined, like most build
  // variables that are not set, cannot be told apart from none: see the README.
  if (pin !== undefined && !/^[\w-]{43}$/.test(pin)) {
    throw new Error("encryptionPin is not a key fingerprint: copy it from the form's setup page");
  }

  if (pin && !options.publicKey) {
    throw new Error("encryptionPin needs a publicKey, to load the form's encryption key");
  }

  // Without a pin the list would promise more than it does: the server could
  // say that the form is not encrypted at all.
  if (options.unencryptedFields !== undefined && !pin) {
    throw new Error("unencryptedFields needs an encryptionPin");
  }

  // In a text, "name" would also be found in "surname".
  if (options.unencryptedFields !== undefined && !Array.isArray(options.unencryptedFields)) {
    throw new Error("unencryptedFields has to be a list of names");
  }

  const unencryptedFields = new Set(options.unencryptedFields);

  let cachedSchema: FormSchema | null = null;
  let isOutdated = false;

  async function loadSchema(): Promise<FormSchema | null> {
    if (!fetchSchema) return null;

    cachedSchema = await fetchSchema(isOutdated);
    isOutdated = false;

    return cachedSchema;
  }

  function forgetSchema() {
    cachedSchema = null;
    isOutdated = true;
  }

  function getSubmitConfig(schema: FormSchema | null): FormSchema | SubmitConfig {
    if (schema) return schema;

    return {
      submitUrl: `${API_BASE_URL}/api/v1/form/${formId}`,
      honeypotField: options.honeypotField,
      botProtection: options.botProtection,
    };
  }

  /**
   * The names of the fields to send unencrypted too, for a form that encrypts
   * only some. Which ones it encrypts is the server's word, so with a pin the
   * website has to name each of the others. When it misses one, everything is
   * encrypted: then nothing leaks and nothing gets lost.
   */
  function getReadableNames(names: string[], encryption?: FormEncryption | null): string[] {
    if (encryption?.mode !== "fields" || !Array.isArray(encryption.fields)) return [];

    // The last two mean something else next to a locked submission.
    const locked = new Set([...encryption.fields, "_locale", "_encrypted"]);
    const readable = names.filter((name) => !locked.has(name));
    const missed = pin ? readable.filter((name) => !unencryptedFields.has(name)) : [];

    if (missed.length && unencryptedFields.size) {
      console.warn(
        `[FormRelay] All fields are encrypted, as unencryptedFields misses: ${missed.join(", ")}`,
      );
    }

    return missed.length ? [] : readable;
  }

  /**
   * Loaded on demand, so forms without encryption don't pay for it. All fields
   * are locked. In a form that encrypts only some, the others are sent next to
   * that for FormRelay to use: what the team opens is what the visitor sent.
   *
   * A language code in `_locale` stays readable: the server needs it to answer
   * in the visitor's language. With a pin only when the website lists it, as
   * the server could ask for something else under that name.
   */
  async function lockSubmission(data: Record<string, unknown>, schema: FormSchema | null) {
    const { lockFields, toPlain } = await import("./encryption");
    const all = toPlain(data);
    const { _locale, ...rest } = all;
    const mayReadLocale = !pin || unencryptedFields.has("_locale");
    const hasLocale =
      mayReadLocale && typeof _locale === "string" && /^[a-z]{2}([-_][a-z]{2})?$/i.test(_locale);
    const fields = hasLocale ? rest : all;
    const block = await lockFields(fields, formId, schema?.encryption, pin);
    const readable = getReadableNames(Object.keys(fields), schema?.encryption);

    return {
      ...Object.fromEntries(readable.map((name) => [name, fields[name]])),
      _encrypted: block,
      ...(hasLocale ? { _locale } : {}),
    };
  }

  return {
    async getSchema() {
      const schema = await loadSchema();
      if (!schema) {
        throw new Error("Cannot fetch schema without a publicKey");
      }
      return schema;
    },

    async submit(data: Record<string, unknown>, submitOptions?: SubmitOptions) {
      let schema = cachedSchema;
      let fields = data;

      try {
        schema ??= await loadSchema();

        // Only a bot fills in the trap. With a pin the website has to name it:
        // the server could name a real field, to learn whether it is filled in.
        const honeypot = schema ? schema.honeypotField : options.honeypotField;
        const trap = pin ? options.honeypotField : honeypot;
        if (trap && data[trap]) return { success: false, error: honeypotError() };
        if (honeypot && data[honeypot] === "") {
          const { [honeypot]: _, ...rest } = data;
          fields = rest;
        }

        if (schema?.encryption || pin) {
          fields = await lockSubmission(fields, schema);
        }
      } catch (error) {
        // A form without encryption whose schema does not load.
        if (!schema && !pin) throw error;

        forgetSchema();
        return {
          success: false,
          error: new EncryptionError(error instanceof Error ? error.message : String(error)),
        };
      }

      const result = await submitForm(fields, getSubmitConfig(schema), httpClient, submitOptions);

      // The key, or what the form encrypts, changed since the schema was
      // loaded: load it again next time.
      if (
        !result.success &&
        /#(unknown-encryption-key|encryption-required|invalid-encrypted-submission)$/.test(
          result.error.type,
        )
      ) {
        forgetSchema();
      }

      return result;
    },
  };
}
