import type { BotProtectionWidget } from "./types";
import { loadScript } from "./load-script";

export type { BotProtectionWidget };

/** A token counts for two minutes. */
const TOKEN_LIFETIME = 110_000;

export interface RecaptchaV3Options {
  siteKey: string;
  action?: string;
}

export async function loadRecaptchaV3(options: RecaptchaV3Options): Promise<BotProtectionWidget> {
  const scriptUrl = `https://www.google.com/recaptcha/api.js?render=${options.siteKey}`;
  await loadScript(scriptUrl);

  if (typeof window.grecaptcha === "undefined") {
    throw new Error(
      "reCAPTCHA failed to initialize after script load. " +
        "This may be caused by an ad blocker or content security policy.",
    );
  }

  await new Promise<void>((resolve) => {
    window.grecaptcha.ready(() => resolve());
  });

  const action = options.action ?? "submit";
  let timer: ReturnType<typeof setTimeout> | undefined;
  let refresh: (() => void) | undefined;

  return {
    async getToken(): Promise<string> {
      return window.grecaptcha.execute(options.siteKey, { action });
    },
    untilStale() {
      clearTimeout(timer);

      return new Promise<void>((resolve) => {
        refresh = resolve;
        timer = setTimeout(resolve, TOKEN_LIFETIME);
      });
    },
    reset() {
      refresh?.();
    },
    remove() {
      clearTimeout(timer);
    },
  };
}
