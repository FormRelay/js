import { compactDecrypt, importJWK } from "jose";
import { describe, expect, test, vi } from "vitest";
import vectors from "../test-vectors/encryption.json";
import { createForm } from "./client";
import type { FormClientOptions } from "./client";
import type { HttpAdapter, HttpResponse } from "./http/types";

const SCHEMA_RESPONSE = {
  data: {
    id: "01abc",
    name: "Test Form",
    is_active: true,
    fields: [
      {
        name: "email",
        label: "Email",
        type: "email",
        is_required: true,
        html_input_type: "email",
        options: null,
        help_text: null,
        order: 0,
      },
    ],
    validation_schema: { type: "object" },
    honeypot_field: "_hp_phone",
    bot_protection: { type: "turnstile", site_key: "0x-key" },
    submit_url: "https://formrelay.app/api/v1/form/01abc",
  },
};

function createMockHttpClient(): HttpAdapter {
  return {
    get: vi.fn(
      async (): Promise<HttpResponse> => ({
        status: 200,
        headers: { get: () => null },
        json: () => Promise.resolve(SCHEMA_RESPONSE),
      }),
    ),
    post: vi.fn(
      async (): Promise<HttpResponse> => ({
        status: 200,
        headers: { get: () => null },
        json: () => Promise.resolve({ message: "Form submitted successfully." }),
      }),
    ),
  };
}

describe("createForm", () => {
  test("getSchema returns transformed schema", async () => {
    const client = createMockHttpClient();
    const form = createForm("01abc", {
      publicKey: "pk_fr_test",
      httpClient: client,
    });

    const schema = await form.getSchema();

    expect(schema.id).toBe("01abc");
    expect(schema.isActive).toBe(true);
    expect(schema.honeypotField).toBe("_hp_phone");
    expect(schema.botProtection?.siteKey).toBe("0x-key");
  });

  test("submit fetches schema first if not cached", async () => {
    const client = createMockHttpClient();
    const form = createForm("01abc", {
      publicKey: "pk_fr_test",
      httpClient: client,
    });

    const result = await form.submit({ email: "test@example.com" });

    expect(client.get).toHaveBeenCalledTimes(1);
    expect(client.post).toHaveBeenCalledTimes(1);
    expect(result.success).toBe(true);
  });

  test("submit reuses cached schema", async () => {
    const client = createMockHttpClient();
    const form = createForm("01abc", {
      publicKey: "pk_fr_test",
      httpClient: client,
    });

    await form.getSchema();
    await form.submit({ email: "test@example.com" });

    expect(client.get).toHaveBeenCalledTimes(1);
  });

  test("submit injects honeypot and bot token", async () => {
    const client = createMockHttpClient();
    const form = createForm("01abc", {
      publicKey: "pk_fr_test",
      httpClient: client,
    });

    await form.submit({ email: "test@example.com" }, { botToken: "turnstile-token" });

    expect(client.post).toHaveBeenCalledWith(
      "https://formrelay.app/api/v1/form/01abc",
      {
        email: "test@example.com",
        _hp_phone: "",
        "cf-turnstile-response": "turnstile-token",
      },
      { headers: {} },
    );
  });

  test("uses hardcoded API base URL", async () => {
    const client = createMockHttpClient();
    const form = createForm("01abc", {
      publicKey: "pk_fr_test",
      httpClient: client,
    });

    await form.getSchema();

    expect(client.get).toHaveBeenCalledWith(
      "https://formrelay.app/api/v1/form/01abc/schema",
      expect.any(Object),
    );
  });

  test("submit without publicKey uses constructed URL", async () => {
    const client = createMockHttpClient();
    const form = createForm("01abc", {
      httpClient: client,
    });

    await form.submit({ email: "test@example.com" });

    expect(client.get).not.toHaveBeenCalled();
    expect(client.post).toHaveBeenCalledWith(
      "https://formrelay.app/api/v1/form/01abc",
      { email: "test@example.com" },
      { headers: {} },
    );
  });

  test("submit without schema uses botProtection and honeypotField options", async () => {
    const client = createMockHttpClient();
    const form = createForm("01abc", {
      httpClient: client,
      botProtection: { type: "turnstile", siteKey: "0x-key" },
      honeypotField: "_hp_phone",
    });

    await form.submit({ email: "test@example.com" }, { botToken: "token-123" });

    expect(client.get).not.toHaveBeenCalled();
    expect(client.post).toHaveBeenCalledWith(
      "https://formrelay.app/api/v1/form/01abc",
      {
        email: "test@example.com",
        _hp_phone: "",
        "cf-turnstile-response": "token-123",
      },
      { headers: {} },
    );
  });

  test("schema values take precedence over options", async () => {
    const client = createMockHttpClient();
    const form = createForm("01abc", {
      publicKey: "pk_fr_test",
      httpClient: client,
      honeypotField: "_hp_custom",
    });

    await form.getSchema();
    await form.submit({ email: "test@example.com" });

    // Schema has honeypotField: "_hp_phone", options have "_hp_custom"
    // Schema should win
    expect(client.post).toHaveBeenCalledWith(
      "https://formrelay.app/api/v1/form/01abc",
      {
        email: "test@example.com",
        _hp_phone: "",
      },
      expect.any(Object),
    );
  });

  describe("with encryption", () => {
    const encryptedSchema = {
      data: {
        ...SCHEMA_RESPONSE.data,
        id: vectors.form,
        encryption: {
          mode: "required",
          key: { kid: vectors.form_key.kid, ...vectors.form_key.public },
          statements: vectors.statements,
        },
      },
    };

    function clientWith(schema: unknown, post?: { status: number; body: unknown }): HttpAdapter {
      const client = createMockHttpClient();
      client.get = vi.fn(async () => ({
        status: 200,
        headers: { get: () => null },
        json: () => Promise.resolve(schema),
      }));
      if (post) {
        client.post = vi.fn(async () => ({
          status: post.status,
          headers: { get: () => null },
          json: () => Promise.resolve(post.body),
        }));
      }
      return client;
    }

    test("sends the fields locked, next to the fields that the server needs", async () => {
      const client = clientWith(encryptedSchema);
      const form = createForm(vectors.form, {
        publicKey: "pk_fr_test",
        httpClient: client,
        encryptionPin: vectors.signing_keys[0].kid,
        unencryptedFields: ["_locale"],
      });

      const result = await form.submit(
        { email: "zoe@example.com", _locale: "nl" },
        { botToken: "token" },
      );

      expect(result.success).toBe(true);
      const body = vi.mocked(client.post).mock.calls[0][1] as Record<string, string>;
      expect(Object.keys(body).sort()).toEqual([
        "_encrypted",
        "_hp_phone",
        "_locale",
        "cf-turnstile-response",
      ]);
      expect(JSON.stringify(body)).not.toContain("zoe@example.com");

      const { plaintext } = await compactDecrypt(
        body._encrypted,
        await importJWK(vectors.form_key.private, "ECDH-ES"),
      );
      expect(JSON.parse(new TextDecoder().decode(plaintext)).fields).toEqual({
        email: "zoe@example.com",
      });
    });

    test("locks a _locale that is not a language code with the other fields", async () => {
      const client = clientWith(encryptedSchema);
      const form = createForm(vectors.form, { publicKey: "pk_fr_test", httpClient: client });

      await form.submit({ _locale: "zoe@example.com" });

      expect(vi.mocked(client.post).mock.calls[0][1]).not.toHaveProperty("_locale");
    });

    test.each([
      ["the server says the form is not encrypted", SCHEMA_RESPONSE, vectors.signing_keys[0].kid],
      ["the key is not signed by the pinned key", encryptedSchema, "a".repeat(43)],
    ])("sends nothing when %s", async (_, schema, encryptionPin) => {
      const client = clientWith(schema);
      const form = createForm(vectors.form, {
        publicKey: "pk_fr_test",
        httpClient: client,
        encryptionPin,
      });

      const result = await form.submit({ email: "zoe@example.com" });

      expect(result).toMatchObject({ success: false, error: { name: "EncryptionError" } });
      expect(client.post).not.toHaveBeenCalled();
    });

    test("sends nothing when the form has no usable key, also without a pin", async () => {
      const client = clientWith({
        data: { ...encryptedSchema.data, encryption: { mode: "optional", key: null } },
      });
      const form = createForm(vectors.form, { publicKey: "pk_fr_test", httpClient: client });

      expect((await form.submit({ email: "zoe@example.com" })).success).toBe(false);
      expect(client.post).not.toHaveBeenCalled();
    });

    test("sends nothing when a pinned form's schema does not load", async () => {
      const client = clientWith(null);
      client.get = vi.fn(() => Promise.reject(new Error("offline")));
      const form = createForm(vectors.form, {
        publicKey: "pk_fr_test",
        httpClient: client,
        encryptionPin: vectors.signing_keys[0].kid,
      });

      expect(await form.submit({ email: "zoe@example.com" })).toMatchObject({
        success: false,
        error: { name: "EncryptionError" },
      });
      expect(client.post).not.toHaveBeenCalled();
    });

    test("recovers once the server has a usable key again", async () => {
      const client = clientWith(encryptedSchema);
      const usable = client.get;
      client.get = clientWith({
        data: { ...encryptedSchema.data, encryption: { mode: "required", key: null } },
      }).get;
      const form = createForm(vectors.form, { publicKey: "pk_fr_test", httpClient: client });

      expect((await form.submit({ email: "zoe@example.com" })).success).toBe(false);
      client.get = usable;
      expect((await form.submit({ email: "zoe@example.com" })).success).toBe(true);
    });

    test("refuses a file, which JSON would silently drop", async () => {
      const client = clientWith(encryptedSchema);
      const form = createForm(vectors.form, { publicKey: "pk_fr_test", httpClient: client });

      expect((await form.submit({ photo: new Blob(["x"]) })).success).toBe(false);
      expect((await form.submit(new FormData() as never)).success).toBe(false);
      expect(client.post).not.toHaveBeenCalled();
    });

    test.each(["unknown-encryption-key", "encryption-required", "invalid-encrypted-submission"])(
      "loads the schema again after the server answered %s",
      async (type) => {
        const client = clientWith(encryptedSchema, {
          status: 422,
          body: { type: `https://formrelay.app/docs/api-errors#${type}` },
        });
        const form = createForm(vectors.form, { publicKey: "pk_fr_test", httpClient: client });

        await form.submit({ email: "zoe@example.com" });
        await form.submit({ email: "zoe@example.com" });

        expect(client.get).toHaveBeenCalledTimes(2);
        // Without a cache mode: Cloudflare Workers throws on "default".
        expect(vi.mocked(client.get).mock.calls[0][1]).toStrictEqual({
          headers: { "X-Form-Public-Key": "pk_fr_test" },
        });
        // Past every cache: one of them may have handed out the outdated schema.
        expect(vi.mocked(client.get).mock.calls[1][1]).toEqual({
          headers: { "X-Form-Public-Key": "pk_fr_test" },
          cache: "no-store",
        });
      },
    );

    describe("of some fields", () => {
      const pin = vectors.signing_keys[0].kid;
      const data = { email: "zoe@example.com", bsn: "123456782", _locale: "nl" };

      async function submitTo(
        encryption: object,
        options: Partial<FormClientOptions>,
        sent: Record<string, unknown> = data,
      ) {
        const client = clientWith({
          data: {
            ...encryptedSchema.data,
            encryption: { ...encryptedSchema.data.encryption, ...encryption },
          },
        });
        const form = createForm(vectors.form, {
          publicKey: "pk_fr_test",
          httpClient: client,
          ...options,
        });
        expect((await form.submit(sent)).success).toBe(true);
        const { _encrypted, ...readable } = vi.mocked(client.post).mock.calls[0][1] as Record<
          string,
          string
        >;
        const { plaintext } = await compactDecrypt(
          _encrypted,
          await importJWK(vectors.form_key.private, "ECDH-ES"),
        );

        return { readable, locked: JSON.parse(new TextDecoder().decode(plaintext)) };
      }

      const some = { mode: "fields", fields: ["bsn"] };
      const everything = { email: "zoe@example.com", bsn: "123456782" };

      test.each([
        ["without a pin", {}],
        [
          "with a pin and the others listed",
          { encryptionPin: pin, unencryptedFields: ["email", "_locale"] },
        ],
        [
          "with a pin and too much listed",
          { encryptionPin: pin, unencryptedFields: ["email", "_locale", "bsn"] },
        ],
      ])("leaves the others readable %s", async (_, options) => {
        expect(await submitTo(some, options)).toEqual({
          readable: { email: "zoe@example.com", _hp_phone: "", _locale: "nl" },
          locked: { v: 1, fields: everything },
        });
      });

      test.each([
        ["the website lists nothing", some, {}],
        ["the website misses a field", some, { unencryptedFields: ["name"] }],
        [
          "the server leaves a field out that the website does not list",
          { mode: "fields", fields: [] },
          { unencryptedFields: ["email"] },
        ],
        ["the server names no fields", { mode: "fields" }, { unencryptedFields: ["email"] }],
        ["the form encrypts everything", {}, { unencryptedFields: ["email", "bsn"] }],
      ])("leaves nothing of a pinned form readable when %s", async (_, encryption, options) => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

        expect(await submitTo(encryption, { encryptionPin: pin, ...options })).toEqual({
          readable: { _hp_phone: "" },
          locked: { v: 1, fields: { ...everything, _locale: "nl" } },
        });
        warn.mockRestore();
      });

      test("never sends a name readable that means something else to the server", async () => {
        const { readable, locked } = await submitTo(
          some,
          { encryptionPin: pin, unencryptedFields: ["email", "_locale", "_encrypted"] },
          { email: "zoe@example.com", _locale: "not a language", _encrypted: "mine" },
        );

        expect(readable).toEqual({ email: "zoe@example.com", _hp_phone: "" });
        expect(locked.fields).toEqual({
          email: "zoe@example.com",
          _locale: "not a language",
          _encrypted: "mine",
        });
      });

      test("locks the language too, unless the website lists it", async () => {
        const options = { encryptionPin: pin, unencryptedFields: ["email"] };

        expect(await submitTo(some, options)).toEqual({
          readable: { email: "zoe@example.com", _hp_phone: "" },
          locked: { v: 1, fields: { ...everything, _locale: "nl" } },
        });
      });

      test("goes by the names that JSON gives", async () => {
        class Model {
          constructor(private attributes: Record<string, unknown>) {}
          toJSON() {
            return this.attributes;
          }
        }
        const model = new Model({ email: "zoe@example.com", bsn: "123456782" });

        expect(await submitTo(some, {}, model as unknown as Record<string, unknown>)).toEqual({
          readable: { email: "zoe@example.com", _hp_phone: "" },
          locked: { v: 1, fields: everything },
        });
      });

      test("goes by the list it was made with", async () => {
        const unencryptedFields = ["email"];
        const client = clientWith({
          data: {
            ...encryptedSchema.data,
            encryption: { ...encryptedSchema.data.encryption, mode: "fields", fields: [] },
          },
        });
        const form = createForm(vectors.form, {
          publicKey: "pk_fr_test",
          httpClient: client,
          encryptionPin: pin,
          unencryptedFields,
        });
        unencryptedFields.push("bsn");
        vi.spyOn(console, "warn").mockImplementationOnce(() => {});
        await form.submit(data);

        expect(vi.mocked(client.post).mock.calls[0][1]).not.toHaveProperty("bsn");
      });

      test("refuses a list that is text", () => {
        expect(() =>
          createForm(vectors.form, {
            publicKey: "pk_fr_test",
            encryptionPin: pin,
            unencryptedFields: "email, bsn_consent" as unknown as string[],
          }),
        ).toThrow("a list of names");
      });

      test("needs a pin to promise what may be sent unencrypted", () => {
        expect(() =>
          createForm(vectors.form, { publicKey: "pk_fr_test", unencryptedFields: ["email"] }),
        ).toThrow("encryptionPin");
      });
    });

    test("needs a public key to use a pin", () => {
      expect(() => createForm(vectors.form, { encryptionPin: "a".repeat(43) })).toThrow(
        "publicKey",
      );
    });

    test.each(["", "undefined", "pk_fr_test"])("refuses %j as a pin", (encryptionPin) => {
      expect(() => createForm(vectors.form, { publicKey: "pk_fr_test", encryptionPin })).toThrow(
        "not a key fingerprint",
      );
    });
  });
});
