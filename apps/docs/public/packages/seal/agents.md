# seal — Agent usage

Configure a coding agent for @nexload-sdk/seal.

**Topic:** agents
**Package:** `@nexload-sdk/seal` v0.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/seal/agents/
## Install matching skills

### seal

[Trigger](https://github.com/gecut/nexload-sdk/blob/main/skills/seal/SKILL.md)

```text
Use when credentials or secrets must be stored by Payload CMS but read only by an API service with @nexload-sdk/seal: createSealer, createOpener, purpose, X25519 keys from openssl, key rotation, SEAL_* errors, or sealedCredentialsField and its admin component. Not for payment-specific setup (payment-cms, payment-api).
```

```bash
npx skills add gecut/nexload-sdk --skill seal
```

The skill covers per-project X25519 keys, purpose binding, the sealer/opener split, the Payload sealed-credentials field, reading tokens through the database adapter and key rotation.

## Project AGENTS.md

```markdown
For @nexload-sdk/seal, load the seal skill. CMS and browser code import only @nexload-sdk/seal and @nexload-sdk/seal/payload*; only API code imports @nexload-sdk/seal/open. Check public exports against the installed version before editing.
```

## Package context

[Scoped Markdown bundle](/nexload-sdk/packages/seal/llms.txt).

## Prompts

```text
Store each SMS provider's API key in my Payload sms-providers collection so CMS cannot read it, and open it in my API service. Use the seal skill.
```

```text
Rotate our NEXLOAD_SEAL key pair without breaking stored credentials, using the seal skill.
```
