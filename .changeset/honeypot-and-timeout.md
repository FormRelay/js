---
"@formrelay/core": minor
"@formrelay/vue": minor
"@formrelay/nuxt": minor
---

A filled-in honeypot field is refused with a `HoneypotError`, and nothing is sent. Until now the package emptied the field first, so bots got through. With an `encryptionPin`, pass the field's name as `honeypotField` for this. Requests now stop after 30 seconds, or after the new `timeout` option.
