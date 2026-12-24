import type { HttpAdapter } from "./http/types";
import type { BotProtection, FormSchema, SubmitOptions } from "./types";
import type { SubmitConfig, SubmitResult } from "./submit";
import { createFetchAdapter } from "./http/fetch";
import { createSchemaFetcher } from "./schema";
import { submitForm } from "./submit";
import { EncryptionError } from "./errors";
import { API_BASE_URL } from "./constants";

export interface FormClientOptions {
  publicKey?: string;
  httpClient?: HttpAdapter;
  botProtection?: BotProtection;
  honeypotField?: string;
  /**
   * The fingerprint of your team's key, from the form's setup page. With it,
   * the form only ever sends submissions that your team alone can read: the
   * key has to be signed by your team, and no field is sent unencrypted.
   */
  encryptionPin?: string;
}

export interface FormClient {
  getSchema(): Promise<FormSchema>;
  submit(data: Record<string, unknown>, options?: SubmitOptions): Promise<SubmitResult>;
}

export function createForm(formId: string, options: FormClientOptions = {}): FormClient {
  const httpClient = options.httpClient ?? createFetchAdapter();

  const fetchSchema = options.publicKey
    ? createSchemaFetcher(formId, API_BASE_URL, options.publicKey, httpClient)
    : null;

  // An empty one must not mean "no pin". One that is undefined, like most build
  // variables that are not set, cannot be told apart from none: see the README.
  if (options.encryptionPin !== undefined && !/^[\w-]{43}$/.test(options.encryptionPin)) {
    throw new Error("encryptionPin is not a key fingerprint: copy it from the form's setup page");
  }

  if (options.encryptionPin && !options.publicKey) {
    throw new Error("encryptionPin needs a publicKey, to load the form's encryption key");
  }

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
   * Loaded on demand, so forms without encryption don't pay for it. Only a
   * language code in `_locale` stays readable: the server needs it to answer
   * in the visitor's language.
   */
  async function lockSubmission(data: Record<string, unknown>, schema: FormSchema | null) {
    const { _locale, ...fields } = data;
    const hasLocale = typeof _locale === "string" && /^[a-z]{2}([-_][a-z]{2})?$/i.test(_locale);
    const { lockFields } = await import("./encryption");
    const block = await lockFields(
      hasLocale ? fields : data,
      formId,
      schema?.encryption,
      options.encryptionPin,
    );

    return { _encrypted: block, ...(hasLocale ? { _locale } : {}) };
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

        if (schema?.encryption || options.encryptionPin) {
          fields = await lockSubmission(data, schema);
        }
      } catch (error) {
        // A form without encryption whose schema does not load.
        if (!schema && !options.encryptionPin) throw error;

        forgetSchema();
        return {
          success: false,
          error: new EncryptionError(error instanceof Error ? error.message : String(error)),
        };
      }

      const result = await submitForm(fields, getSubmitConfig(schema), httpClient, submitOptions);

      // The key changed since the schema was loaded: load it again next time.
      if (
        !result.success &&
        /#(unknown-encryption-key|encryption-required)$/.test(result.error.type)
      ) {
        forgetSchema();
      }

      return result;
    },
  };
}
