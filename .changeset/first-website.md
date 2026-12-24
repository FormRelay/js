---
"@formrelay/core": patch
"@formrelay/vue": patch
"@formrelay/nuxt": patch
---

Fixes for forms you render yourself: the options of a select field have a label and a value, `useFormRelay` calls `onError` when nothing could be sent, a refused submission gets a new bot protection token (when the package loads the widget, with `botProtectionContainer`), and reCAPTCHA v3 asks for a token once in two minutes instead of without a pause.
