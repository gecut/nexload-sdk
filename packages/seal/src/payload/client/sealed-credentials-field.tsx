import type { JSONFieldClientProps } from "payload";

import { Button, FieldDescription, FieldError, useDocumentInfo, useField, useFormFields } from "@payloadcms/ui";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { isSealError } from "../../core/errors.js";
import { createSealer } from "../../seal/sealer.js";
import {
  checkCredentialInputs,
  type CredentialInputField,
  credentialInputs,
  type CredentialIssue,
  type CredentialsJsonSchema,
  credentialsState,
  groupIssues,
  hasStoredCredentials,
  INVALID_CREDENTIALS_INPUT,
  readInputValue,
} from "./helpers.js";

export type SealedCredentialsFieldProps = JSONFieldClientProps & {
  /** SPKI PEM public key; set by `sealedCredentialsField`. */
  publicKey: string;
  purpose: string;
  /** Credentials JSON Schema per discriminator value. */
  schemas: Record<string, CredentialsJsonSchema>;
  discriminatorField: string;
  flagField: string;
};

type InputProps = {
  id: string;
  input: CredentialInputField;
  value: unknown;
  readOnly: boolean | undefined;
  onChange: (raw: boolean | string) => void;
};

const SEAL_FAILED: CredentialIssue = {
  path: "",
  message: "This browser could not seal the credentials. Sealing needs WebCrypto X25519 (Chrome 133+, Firefox 130+, Safari 17+).",
};

const SEAL_KEY_MISCONFIGURED: CredentialIssue = {
  path: "",
  message: "The seal public key is misconfigured on the server. Contact the developer.",
};

/** One credential input, typed by its JSON Schema: checkbox, select, number or password. */
function CredentialInput({ id, input, value, readOnly, onChange }: InputProps) {
  if (input.kind === "boolean") {
    return <input id={id} type="checkbox" disabled={readOnly} checked={value === true} onChange={(event) => onChange(event.target.checked)} />;
  }
  if (input.kind === "enum") {
    return (
      <select id={id} disabled={readOnly} value={typeof value === "string" ? value : ""} onChange={(event) => onChange(event.target.value)}>
        <option value="">-</option>
        {(input.options ?? []).map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    );
  }

  const text = value === undefined ? "" : String(value);

  return input.kind === "number" ? (
    <input id={id} type="number" readOnly={readOnly} value={text} onChange={(event) => onChange(event.target.value)} />
  ) : (
    <input id={id} type="password" autoComplete="new-password" spellCheck={false} readOnly={readOnly} value={text} onChange={(event) => onChange(event.target.value)} />
  );
}

/**
 * Write-only credentials input. The typed values live only in this component's state. They are
 * checked against the selected schema and, only when they pass, sealed in the browser with the
 * project public key; only the token goes into the form, so neither Payload form state nor CMS ever
 * holds the plaintext.
 */
export function SealedCredentialsField({ path, field, publicKey, purpose, schemas, discriminatorField, flagField, readOnly }: SealedCredentialsFieldProps) {
  const { setValue, showError, errorMessage } = useField<string | null>({ path });
  const discriminator = useFormFields(([fields]) => fields[discriminatorField]?.value);
  const { savedDocumentData } = useDocumentInfo();
  const sealer = useMemo(() => createSealer({ publicKey, purpose }), [publicKey, purpose]);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [issues, setIssues] = useState<CredentialIssue[]>([]);
  const [replacing, setReplacing] = useState(false);
  const formDiscriminator = useRef(discriminator);
  // Bumped on every edit and reset; a seal that finishes after a newer edit is dropped.
  const run = useRef(0);
  const schema = typeof discriminator === "string" && Object.hasOwn(schemas, discriminator) ? schemas[discriminator] : undefined;
  const hasCredentials = hasStoredCredentials(savedDocumentData, { discriminatorField, flagField }, discriminator);

  const reset = (markModified: boolean) => {
    run.current += 1;
    setValues({});
    setIssues([]);
    setReplacing(false);
    setValue(null, !markModified);
  };

  useEffect(() => {
    // Runs only when the discriminator changes; `reset` is recreated each render on purpose.
    if (discriminator === formDiscriminator.current) return;
    formDiscriminator.current = discriminator;
    reset(false);
  }, [discriminator]);

  useEffect(() => {
    // A save stored (or kept) the credentials: the typed values are no longer needed.
    reset(false);
  }, [savedDocumentData]);

  // React keeps the state of a tree that it hides, but runs its cleanups: the typed values go then. The
  // effect above empties the rest of the field when the tree is shown again.
  useLayoutEffect(() => () => setValues({}), []);

  if (!schema) return null;

  const change = (input: CredentialInputField, raw: boolean | string) => {
    const next = { ...values, [input.name]: readInputValue(input.kind, raw) };
    const checked = checkCredentialInputs(next, schema);
    const current = ++run.current;

    setValues(next);
    setIssues(checked.status === "invalid" ? checked.issues : []);

    if (checked.status !== "valid") {
      setValue(checked.status === "invalid" ? INVALID_CREDENTIALS_INPUT : null);

      return;
    }

    // Until the token is ready the form holds a value the field's validation refuses.
    setValue(INVALID_CREDENTIALS_INPUT);
    sealer.seal(checked.data).then(
      (token) => {
        if (current === run.current) setValue(token);
      },
      (error: unknown) => {
        if (current === run.current) setIssues([isSealError(error) && error.code === "SEAL_KEY_INVALID" ? SEAL_KEY_MISCONFIGURED : SEAL_FAILED]);
      },
    );
  };

  const label = typeof field.label === "string" ? field.label : "Credentials";
  const inputs = credentialInputs(schema);
  const grouped = groupIssues(
    issues,
    inputs.map((input) => input.name),
  );

  return (
    <div className="field-type seal-credentials-field">
      <div className="field-label">{label}</div>
      <FieldError path={path} message={errorMessage} showError={showError} />
      {credentialsState({ hasCredentials, replacing }) === "set" ? (
        <div>
          <span>Set</span>{" "}
          {readOnly ? null : (
            <Button buttonStyle="secondary" size="small" onClick={() => setReplacing(true)}>
              Replace
            </Button>
          )}
        </div>
      ) : (
        <div>
          {inputs.map((input) => (
            <div key={input.name} className="field-type text">
              <label className="field-label" htmlFor={`${path}-${input.name}`}>
                {input.name}
                {input.required ? <span className="required">*</span> : null}
              </label>
              <CredentialInput
                id={`${path}-${input.name}`}
                input={input}
                value={values[input.name]}
                readOnly={readOnly}
                onChange={(raw) => change(input, raw)}
              />
              {(grouped.byName.get(input.name) ?? []).map((issue) => (
                <p key={issue.message} className="field-error">
                  {issue.message}
                </p>
              ))}
            </div>
          ))}
          {grouped.other.map((issue) => (
            <p key={issue.message} className="field-error">
              {issue.message}
            </p>
          ))}
          {hasCredentials ? (
            <Button buttonStyle="secondary" size="small" onClick={() => reset(true)}>
              Keep stored credentials
            </Button>
          ) : null}
        </div>
      )}
      <FieldDescription path={path} description={field.admin?.description} />
    </div>
  );
}
