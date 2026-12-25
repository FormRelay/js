# @formrelay/core

Framework-agnostic core client for [FormRelay](https://formrelay.app) — fetch form schemas, submit forms, validate data, and integrate bot protection.

## Install

```bash
npm install @formrelay/core
```

## Quick start

```ts
import { createForm } from "@formrelay/core";

const form = createForm("your-form-id", {
  publicKey: "pk_fr_...",
});

const schema = await form.getSchema();
const result = await form.submit({ email: "john@example.com" });

if (result.success) {
  console.log(result.message);
}
```

## Bots and slow connections

- **Honeypot.** When the form has one, `submit()` sends the hidden field for you, so your page doesn't need it. It does catch more bots when you add the input yourself: hide it with CSS, give it `tabindex="-1"` and `autocomplete="off"` so that no browser fills it in for a visitor, name it `schema.honeypotField` and pass its value along. When that is filled in, nothing is sent and you get a `HoneypotError`. With an `encryptionPin`, also pass the name as the `honeypotField` option: the package only takes it from your own code then, as a server that lies could name a real field to learn whether it is filled in.
- **Timeout.** A request stops after 30 seconds. Set `timeout` (in milliseconds) for another limit, or 0 for none. `submit()` then throws a `TimeoutError`, as it throws when there is no connection. With a pin you get an `EncryptionError` when it was the key that didn't load. After a `TimeoutError` the form may have arrived all the same. Browsers without `AbortSignal.timeout`, such as Safari 15, have no limit.

## Entrypoints

| Import                         | Description                                            |
| ------------------------------ | ------------------------------------------------------ |
| `@formrelay/core`              | Main client — schema fetching, submission, error types |
| `@formrelay/core/validation`   | Optional JSON Schema 2020-12 validation                |
| `@formrelay/core/turnstile`    | Cloudflare Turnstile widget loader                     |
| `@formrelay/core/recaptcha-v2` | Google reCAPTCHA v2 widget loader                      |
| `@formrelay/core/recaptcha-v3` | Google reCAPTCHA v3 widget loader                      |
| `@formrelay/core/encryption`   | Open encrypted submissions in your own app             |

All entrypoints are tree-shakeable — unused code is never bundled.

## Encrypted forms

When a form has end-to-end encryption on, the fields are locked in the visitor's browser and only your team can read them. A form can also encrypt only some of its fields. This works by itself, as long as you pass a `publicKey`. The code for it is only loaded for encrypted forms.

Pass `encryptionPin` (from the form's setup page) to be sure of it:

```ts
const form = createForm("your-form-id", {
  publicKey: "pk_fr_...",
  encryptionPin: "...",
});
```

With a pin, the key has to be signed by your team, and no field is sent unencrypted, except those you list yourself (see below). When that is not possible, `submit()` returns an `EncryptionError` and sends nothing. The pin keeps working when your team changes its keys. When you changed them because one leaked, put the new pin in your site too.

A pin that is `undefined` is no pin. When it comes from a build variable, add `?? ""`, so that a variable you forgot to set is an error: `encryptionPin: import.meta.env.VITE_FORMRELAY_PIN ?? ""`.

Without a pin, FormRelay decides whether the form is encrypted and with which key. A page that was open before you switched encryption on, or opened within a minute after, keeps sending unencrypted until it is reloaded or refused. A form that requires encryption refuses those submissions; one that has it as optional stores them.

Three things stay readable next to the locked fields, because FormRelay needs them to answer: a language code in `_locale`, the empty honeypot field and the bot protection token. With a pin, `_locale` is locked too, unless you list it in `unencryptedFields`: without it, FormRelay answers in the form's own language. Files can't be sent with an encrypted form.

### Encrypt only some fields

Which fields a form encrypts is set in FormRelay. The package locks the whole submission, and sends the fields that are not encrypted as usual too, for FormRelay to use. Without a pin, it follows what FormRelay says. With a pin it doesn't take FormRelay's word for it: name the fields that may be sent unencrypted in your own code.

```ts
const form = createForm("your-form-id", {
  publicKey: "pk_fr_...",
  encryptionPin: "...",
  unencryptedFields: ["name", "email"],
});
```

- **Write the inputs yourself**, with your own labels and names. When you build them from the schema, a server that lies could put the label "Social security number" on the field `name`, which may be sent unencrypted. Error texts come from the server too, so show your own when that matters.
- **Take a field out of the list when you encrypt it in FormRelay later.** A field that FormRelay says is encrypted is not sent unencrypted, but the pin is there for when FormRelay's word is wrong.
- When a submission has a field that is not in the list and not encrypted in FormRelay either, nothing of it is sent unencrypted, and the console names the field. No submission is lost, but FormRelay can't use its fields in notifications, search or conditions.
- When you switch the form to encrypt all fields, remove the list.

FormRelay sees the names of the fields that a form encrypts, not what is in them.

## Open submissions in your own app

Your own admin can show the submissions of an encrypted form. Each browser gets its own key, and your team decides in FormRelay which forms that key opens.

```ts
import { getAppKey, openSubmission } from "@formrelay/core/encryption";

const appKey = await getAppKey();
```

1. Show `JSON.stringify(appKey.publicKey)` once. A teammate pastes it in FormRelay under Settings, Encryption, "Connect an app", and picks the forms.
2. Let your server fetch the submissions and the form's keys from the REST API with a personal access token, and pass them on. The token stays on your server, where encrypted submissions stay locked:
   - `GET https://formrelay.app/api/v1/forms/{form}/submissions`
   - `GET https://formrelay.app/api/v1/forms/{form}/keys?app={appKey.id}`
3. Open them in the browser:

```ts
for (const submission of submissions) {
  try {
    const fields = submission.encrypted_payload
      ? await openSubmission(submission, formKeys, appKey)
      : { ...submission.data, ...submission.additional_data };
  } catch (error) {
    // Show that this one can't be opened, and go on with the rest.
  }
}
```

When the form encrypts only some fields, `openSubmission()` still returns all of them, as the visitor sent them. It doesn't use the readable ones in `data`, which someone could have changed.

`openSubmission()` throws a `MissingKeyError` when this browser was not given the key, and another error when nobody can open the submission. Always catch that: anyone can send your form something unreadable. The fields are what the visitor sent and FormRelay could not check them, so treat them as input from a stranger.

`getAppKey()` keeps the key in IndexedDB, where no script can read it, but any script on your page can use it. So this protects what is stored on your server and in its backups, not against someone who takes over the server and changes the page.

- People who share a browser each need their own key: pass a name, as in `getAppKey("user-" + user.id)`. Without it, the next person uses the key of the one before.
- Clearing the site's data removes the key, and Safari may do that after a week without a visit. Then connect the new one: no submissions are lost, as long as your team still has access in FormRelay.
- After your team removed the app, FormRelay does not take its key again. Call `forgetAppKey()` with the same name and connect the new key.
- After your team started over with new keys, connect the same key again and don't forget it. It may be the only one left that opens the older submissions, and it can't be recovered.

A recovery kit is made in FormRelay only. Your app can't make or show one, as it never has the keys that a kit opens. It doesn't need one either: when an app loses its key, connect a new one.

## Framework packages

For Vue, Nuxt, or React, use the framework-specific packages instead:

- [`@formrelay/vue`](https://www.npmjs.com/package/@formrelay/vue) — composable + renderless component
- [`@formrelay/nuxt`](https://www.npmjs.com/package/@formrelay/nuxt) — Nuxt module with auto-imports and SSR
- `@formrelay/react` — coming soon

## Documentation

[formrelay.app/docs](https://formrelay.app/docs)

## License

MIT
