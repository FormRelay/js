# @formrelay/vue

Vue 3 composable and renderless component for [FormRelay](https://formrelay.app).

## Install

```bash
npm install @formrelay/vue @formrelay/core
```

## Quick start

```vue
<script setup>
import { useFormRelay } from "@formrelay/vue";

const { fields, values, errors, submit, submitting, submitted, canSubmit } = useFormRelay({
  formId: "your-form-id",
  publicKey: "pk_fr_...",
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

## Renderless component

```vue
<template>
  <FormRelay
    form-id="your-form-id"
    public-key="pk_fr_..."
    v-slot="{ fields, values, errors, submit, canSubmit }"
  >
    <!-- Your markup here -->
  </FormRelay>
</template>
```

## Encrypted forms

Forms with end-to-end encryption work by themselves when you pass a `publicKey`. Pass `encryptionPin` (`encryption-pin` on the component) to make sure that no field is sent unencrypted. For a form that encrypts only some fields, name the others in `unencryptedFields` (`:unencrypted-fields` on the component), and write each input with its own label and name instead of looping over `fields`: a server that lies could swap the labels. Error texts come from the server too. Both are read once, at setup. When encrypting is not possible, nothing is sent and `onError` gets an `EncryptionError`. See [`@formrelay/core`](https://www.npmjs.com/package/@formrelay/core).

## Using with Nuxt?

Use [`@formrelay/nuxt`](https://www.npmjs.com/package/@formrelay/nuxt) instead for auto-imports and SSR support.

## Documentation

[formrelay.app/docs/integration-vue-sdk](https://formrelay.app/docs/integration-vue-sdk)

## License

MIT
