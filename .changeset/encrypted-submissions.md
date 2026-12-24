---
"@formrelay/core": minor
"@formrelay/vue": minor
"@formrelay/nuxt": minor
---

Support end-to-end encrypted forms. When the form has encryption on, `submit()` locks the fields in the browser so only your team can read them. The code for it is loaded on demand.

New optional `encryptionPin` option on `createForm`, `useFormRelay`, the `<FormRelay>` component and the Nuxt module: the form's key has to be signed by your team, and no field is sent unencrypted. When encrypting is not possible, nothing is sent: `submit()` of `createForm` returns the new `EncryptionError`, and Vue and Nuxt pass it to `onError`.
