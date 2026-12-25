# @formrelay/vue

## 0.5.0

### Minor Changes

- af806a9: Support forms that encrypt only some of their fields. The whole submission is still locked in the visitor's browser, and the fields that are not encrypted are sent as usual too. With an `encryptionPin`, name the fields that may be sent unencrypted in the new `unencryptedFields` option; without it, nothing of a pinned form is sent unencrypted. With a pin, `_locale` is locked as well, unless it is in that list: add it there when your site sends it.
- f25a1c6: A filled-in honeypot field is refused with a `HoneypotError`, and nothing is sent. Until now the package emptied the field first, so bots got through. With an `encryptionPin`, pass the field's name as `honeypotField` for this. Requests now stop after 30 seconds, or after the new `timeout` option.

### Patch Changes

- ace65d5: Keep what a visitor typed before the form's schema has loaded, for pages that write their own inputs.
- Updated dependencies [af806a9]
- Updated dependencies [f25a1c6]
  - @formrelay/core@0.5.0

## 0.4.0

### Minor Changes

- 453c7db: Support end-to-end encrypted forms. When the form has encryption on, `submit()` locks the fields in the browser so only your team can read them. The code for it is loaded on demand.

  New optional `encryptionPin` option on `createForm`, `useFormRelay`, the `<FormRelay>` component and the Nuxt module: the form's key has to be signed by your team, and no field is sent unencrypted. When encrypting is not possible, nothing is sent: `submit()` of `createForm` returns the new `EncryptionError`, and Vue and Nuxt pass it to `onError`.

### Patch Changes

- 970010c: Fixes for forms you render yourself: the options of a select field have a label and a value, `useFormRelay` calls `onError` when nothing could be sent, a refused submission gets a new bot protection token (when the package loads the widget, with `botProtectionContainer`), and reCAPTCHA v3 asks for a token once in two minutes instead of without a pause.
- Updated dependencies [453c7db]
- Updated dependencies [970010c]
- Updated dependencies [200239d]
  - @formrelay/core@0.4.0

## 0.3.0

### Minor Changes

- 08e8080: Add optional `#loading` and `#error` named slots to the `<FormRelay>` component. The `#loading` slot renders while the schema is being fetched, and the `#error` slot renders when the schema fetch fails (with `{ error }` as slot props). Both are fully backwards compatible — when omitted, the default slot receives `schemaLoading` and `schemaError` as before.
- 3886dc7: Make `publicKey` optional on the `<FormRelay>` component and `useFormRelay` composable. When omitted, the schema fetch is skipped and the form renders immediately with empty state for manual form building.

  Add `initialSchema` and `botProtectionContainer` as optional props on the Vue `<FormRelay>` component, matching features already available on the composable. All props now use `PropType` for proper template-level type safety.

  Extract shared `renderFormRelay()` helper for consistent slot rendering across packages.

  The Nuxt `<FormRelay>` component is now an async component wrapping the Nuxt `useFormRelay` composable, providing SSR schema prefetch, automatic `publicKey` injection from runtime config, and secret key support. Only `formId` is required. The Nuxt composable now correctly skips the schema fetch when no `publicKey` is configured.

- 705d5b8: Enable form submission without fetching a schema. `publicKey` is now optional on `createForm` — when omitted, `submit()` constructs the URL from `formId` and the API base URL.

  New optional `botProtection` and `honeypotField` options on `createForm`, `useFormRelay`, and the `<FormRelay>` component allow SDK-managed bot protection and honeypot without a schema fetch.

  Users who handle bot protection and honeypot entirely manually can omit these options and include the fields directly in form values.

### Patch Changes

- Updated dependencies [705d5b8]
  - @formrelay/core@0.3.0

## 0.2.1

### Patch Changes

- dffd20b: Add column span support for form field layout. The form schema now exposes `columns` (number of grid columns) and each field has a `columnSpan` property controlling its width.

  New `<FormRelayGrid>` component in `@formrelay/vue` and `@formrelay/nuxt` handles CSS grid layout automatically — consumers just define their field template via the `#field` scoped slot.

- Updated dependencies [dffd20b]
  - @formrelay/core@0.2.1

## 0.2.0

### Minor Changes

- 22b536c: Add automatic bot protection. Pass a `botProtectionContainer` ref to `useFormRelay` and the SDK handles widget loading, token acquisition, expiry renewal, reset re-initialization, and cleanup automatically.

  New `@formrelay/core/bot-protection` entrypoint exports `loadBotProtectionWidget` and `runTokenLoop` for framework-agnostic widget lifecycle management.

### Patch Changes

- Updated dependencies [22b536c]
  - @formrelay/core@0.2.0

## 0.1.1

### Patch Changes

- 1da5dd1: Remove `baseUrl` from public API. The FormRelay API URL is now hardcoded. Override via `FORMRELAY_API_URL` env var at build time for local development.

  Nuxt module now supports both Nuxt 3 and Nuxt 4.

- Updated dependencies [1da5dd1]
  - @formrelay/core@0.1.1

## 1.0.0

### Minor Changes

- Initial release of the FormRelay JS SDK.
  - `@formrelay/core`: Schema fetching, form submission, validation, bot protection widget loaders
  - `@formrelay/vue`: `useFormRelay` composable and `<FormRelay>` renderless component
  - `@formrelay/nuxt`: Nuxt module with auto-imports, runtime config, SSR schema fetch

### Patch Changes

- Updated dependencies
  - @formrelay/core@1.0.0
