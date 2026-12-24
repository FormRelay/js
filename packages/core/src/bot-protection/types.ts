export interface BotProtectionWidget {
  getToken(): Promise<string>;
  /**
   * For a widget that has a new token at every call: resolves when the last
   * one is about to expire, or was used and the widget is reset.
   */
  untilStale?(): Promise<void>;
  reset(): void;
  remove(): void;
}

declare global {
  interface Window {
    turnstile: {
      render(
        container: HTMLElement,
        options: {
          sitekey: string;
          callback: (token: string) => void;
          "error-callback"?: () => void;
          "expired-callback"?: () => void;
          theme?: "light" | "dark" | "auto";
          appearance?: "always" | "execute" | "interaction-only";
          language?: string;
          size?: "normal" | "compact" | "flexible";
        },
      ): string;
      reset(widgetId: string): void;
      remove(widgetId: string): void;
    };
    grecaptcha: {
      render(
        container: HTMLElement,
        options: {
          sitekey: string;
          callback: (token: string) => void;
          "error-callback"?: () => void;
          "expired-callback"?: () => void;
          theme?: "light" | "dark";
          size?: "compact" | "normal";
          tabindex?: number;
        },
      ): number;
      reset(widgetId: number): void;
      getResponse(widgetId: number): string;
      ready(callback: () => void): void;
      execute(siteKey: string, options: { action: string }): Promise<string>;
    };
  }
}
