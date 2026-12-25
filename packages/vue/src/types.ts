import type {
  BotProtection,
  FormField,
  FormRelayError,
  FormSchema,
  JsonSchema,
} from "@formrelay/core";
import type { ComputedRef, Ref } from "vue";

export interface UseFormRelayOptions {
  formId: string;
  publicKey?: string;
  initialSchema?: FormSchema;
  botProtection?: BotProtection;
  honeypotField?: string;
  /** How long a request may take, in milliseconds. 30 seconds unless you set it, and 0 for no limit. */
  timeout?: number;
  /** The fingerprint of your team's key: no field is sent unencrypted. Read once, at setup. */
  encryptionPin?: string;
  /** With a pin, the fields that may be sent unencrypted, for a form that encrypts only some. Read once, at setup. */
  unencryptedFields?: string[];
  botProtectionContainer?: Ref<HTMLElement | null>;
  validate?: (data: Record<string, unknown>, schema: JsonSchema) => Record<string, string[]>;
  onSuccess?: (result: { message: string }) => void;
  onError?: (error: FormRelayError) => void;
}

export interface UseFormRelayReturn {
  schema: Ref<FormSchema | null>;
  columns: ComputedRef<number>;
  fields: ComputedRef<FormField[]>;
  schemaLoading: Ref<boolean>;
  schemaError: Ref<FormRelayError | null>;

  values: Record<string, unknown>;
  errors: Ref<Record<string, string[]>>;

  submitting: Ref<boolean>;
  submitted: Ref<boolean>;
  canSubmit: ComputedRef<boolean>;

  submit: () => Promise<void>;
  reset: () => void;
  setBotToken: (token: string) => void;

  validationSchema: ComputedRef<JsonSchema | null>;
  botProtection: ComputedRef<BotProtection | null>;
}
