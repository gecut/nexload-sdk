# sms — Agent usage

Configure a coding agent for @nexload-sdk/sms.

**Topic:** agents
**Package:** `@nexload-sdk/sms` v0.2.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/sms/agents/
## Install matching skills

Install the skills whose triggers match the task. Most projects need `sms-cms` and `sms-api`; add `sms-adapter` only when writing a provider adapter.

### sms-cms

[Trigger](https://github.com/gecut/nexload-sdk/blob/main/skills/sms/cms/SKILL.md)

```text
Use when wiring the Payload CMS side of @nexload-sdk/sms: smsPlugin options, the shared templates module and SmsRegister, enqueueSms on req, providers and activation, sensitive OTP templates, admin retry. Not for the API service (sms-api) or provider adapters (sms-adapter).
```

```bash
npx skills add gecut/nexload-sdk --skill sms-cms
```

### sms-api

[Trigger](https://github.com/gecut/nexload-sdk/blob/main/skills/sms/api/SKILL.md)

```text
Use when building the API service of @nexload-sdk/sms: createSmsServer, the operations client with the service token, worker start and stop, sendNow for OTP and its SmsError codes, seal key rotation, or messages stuck queued. Not for the Payload plugin (sms-cms) or adapters (sms-adapter).
```

```bash
npx skills add gecut/nexload-sdk --skill sms-api
```

### sms-adapter

[Trigger](https://github.com/gecut/nexload-sdk/blob/main/skills/sms/adapter/SKILL.md)

```text
Use when writing or testing a provider adapter for @nexload-sdk/sms: defineSmsAdapterDescriptor and defineSmsAdapter, credentials and mapping schemas, SendResult (failed vs thrown), redact, token sanitizing, the mock adapter, or runSmsAdapterContract fixtures. Not for the plugin (sms-cms) or the server (sms-api).
```

```bash
npx skills add gecut/nexload-sdk --skill sms-adapter
```

The three skills cover the CMS/API service split, why CMS never calls a provider, sealed credentials, the shared templates module, `enqueueSms` on the request, sensitive OTP templates, `sendNow` and its errors, the leased worker and its shutdown, idempotency keys, retention, and the adapter contract (failed versus thrown).

## Project AGENTS.md

```markdown
For @nexload-sdk/sms, load sms-cms for Payload work, sms-api for the API service and sms-adapter for provider adapters. Read the package bundle and check public exports against the installed version before editing.
```

## Package context

[Scoped Markdown bundle](/nexload-sdk/packages/sms/llms.txt).

## Prompts

```text
Add @nexload-sdk/sms to my Payload project with Kavenegar: a shared templates module, the plugin, an OTP template marked sensitive and an order notice with enqueueSms. Use the sms-cms skill.
```

```text
Build the SMS API service with the sms-api skill: operations client, createSmsServer, one worker with a graceful stop and flush, and an OTP route that calls sendNow.
```

```text
Write an SMS adapter for <provider> from its docs with the sms-adapter skill, with runSmsAdapterContract fixtures recorded from the documented examples.
```
