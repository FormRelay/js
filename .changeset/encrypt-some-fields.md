---
"@formrelay/core": minor
"@formrelay/vue": minor
"@formrelay/nuxt": minor
---

Support forms that encrypt only some of their fields. The whole submission is still locked in the visitor's browser, and the fields that are not encrypted are sent as usual too. With an `encryptionPin`, name the fields that may be sent unencrypted in the new `unencryptedFields` option; without it, nothing of a pinned form is sent unencrypted. A pinned form also locks `_locale` when that is one of its fields.
