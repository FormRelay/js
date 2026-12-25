import { defineNuxtModule, addImports, addComponent, createResolver } from "@nuxt/kit";

export interface ModuleOptions {
  publicKey?: string;
  secretKey?: string;
  /** The fingerprint of your team's key, for all forms: no field is sent unencrypted but those in a form's `unencryptedFields`. */
  encryptionPin?: string;
}

export default defineNuxtModule<ModuleOptions>({
  meta: {
    name: "@formrelay/nuxt",
    configKey: "formrelay",
  },
  defaults: {},
  setup(options, nuxt) {
    const resolver = createResolver(import.meta.url);

    const existing = nuxt.options.runtimeConfig.public.formrelay as ModuleOptions | undefined;

    nuxt.options.runtimeConfig.public.formrelay = {
      publicKey: options.publicKey,
      encryptionPin: options.encryptionPin ?? existing?.encryptionPin,
    };

    if (options.secretKey) {
      nuxt.options.runtimeConfig.formrelaySecretKey = options.secretKey;
    }

    addImports({
      name: "useFormRelay",
      from: resolver.resolve("./runtime/composables/useFormRelay"),
    });

    addComponent({
      name: "FormRelay",
      filePath: resolver.resolve("./runtime/components/FormRelay"),
    });

    addComponent({
      name: "FormRelayGrid",
      filePath: resolver.resolve("./runtime/components/FormRelayGrid"),
    });
  },
});
