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
   * key has to be signed by your team, and nothing is sent unencrypted.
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

  if (options.encryptionPin && !options.publicKey) {
    throw new Error("encryptionPin needs a publicKey, to load the form's encryption key");
  }

  let cachedSchema: FormSchema | null = null;

  function getSubmitConfig(): FormSchema | SubmitConfig {
    if (cachedSchema) return cachedSchema;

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
  async function lockSubmission(data: Record<string, unknown>) {
    const { _locale, ...fields } = data;
    const hasLocale = typeof _locale === "string" && /^[a-z]{2}([-_][a-z]{2})?$/i.test(_locale);
    const { lockFields } = await import("./encryption");
    const block = await lockFields(
      hasLocale ? fields : data,
      formId,
      cachedSchema?.encryption,
      options.encryptionPin,
    );

    return { _encrypted: block, ...(hasLocale ? { _locale } : {}) };
  }

  return {
    async getSchema() {
      if (!fetchSchema) {
        throw new Error("Cannot fetch schema without a publicKey");
      }
      cachedSchema = await fetchSchema();
      return cachedSchema;
    },

    async submit(data: Record<string, unknown>, submitOptions?: SubmitOptions) {
      if (!cachedSchema && fetchSchema) {
        cachedSchema = await fetchSchema();
      }

      let fields = data;

      if (cachedSchema?.encryption || options.encryptionPin) {
        try {
          fields = await lockSubmission(data);
        } catch (error) {
          return {
            success: false,
            error: new EncryptionError(error instanceof Error ? error.message : String(error)),
          };
        }
      }

      const result = await submitForm(fields, getSubmitConfig(), httpClient, submitOptions);

      // The key changed since the schema was loaded: load it again next time.
      if (
        !result.success &&
        /#(unknown-encryption-key|encryption-required)$/.test(result.error.type)
      ) {
        cachedSchema = null;
      }

      return result;
    },
  };
}
