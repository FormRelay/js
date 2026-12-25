# @formrelay/nuxt

Nuxt module for [FormRelay](https://formrelay.app) — auto-imported composable and component with SSR schema fetching.

## Install

```bash
npm install @formrelay/nuxt
```

## Setup

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ["@formrelay/nuxt"],
  formrelay: {
    publicKey: "pk_fr_...",
  },
});
```

## Usage

`useFormRelay` and `<FormRelay>` are auto-imported — no import statements needed.

```vue
<script setup>
const { fields, values, errors, submit, submitted, canSubmit } = await useFormRelay({
  formId: "your-form-id",
});
</script>

<template>
  <div v-if="submitted">Thanks!</div>

  <form v-else @submit.prevent="submit">
    <div v-for="field in fields" :key="field.name">
      <label>{{ field.label }}</label>
      <input :type="field.htmlInputType" v-model="values[field.name]" />
      <span v-if="errors[field.name]">{{ errors[field.name][0] }}</span>
    </div>
    <button type="submit" :disabled="!canSubmit">Send</button>
  </form>
</template>
```

For forms with [end-to-end encryption](https://www.npmjs.com/package/@formrelay/core), set `encryptionPin` next to `publicKey` in `nuxt.config.ts`, or pass it to `useFormRelay`, to make sure that no field is sent unencrypted. For a form that encrypts only some fields, pass the names of the others to `useFormRelay` or `<FormRelay>` as `unencryptedFields`, and write each input with its own label and name instead of looping over `fields`: a server that lies could swap the labels. Error texts come from the server too.

The schema is fetched server-side during SSR and hydrated to the client — no loading flash.

## Documentation

[formrelay.app/docs/integration-nuxt-sdk](https://formrelay.app/docs/integration-nuxt-sdk)

## License

MIT
