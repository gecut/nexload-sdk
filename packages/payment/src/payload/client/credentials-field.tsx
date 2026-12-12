import type { JSONFieldClientProps } from "payload";

import { Button, FieldDescription, FieldError, useDocumentInfo, useField, useFormFields } from "@payloadcms/ui";
import { useEffect, useRef, useState } from "react";

import {
  type CredentialInputField,
  credentialInputs,
  type CredentialIssue,
  type CredentialsJsonSchema,
  credentialsState,
  hasStoredCredentials,
  INVALID_CREDENTIALS_INPUT,
  readInputValue,
  sealCredentialInputs,
  type SealPublicKey,
} from "./helpers.js";

export type CredentialsFieldProps = JSONFieldClientProps & {
  sealPublicKey: SealPublicKey;
  /** Credentials JSON Schema per method type, built by the plugin from each descriptor. */
  methodTypes: Record<string, CredentialsJsonSchema>;
};

type InputProps = {
  id: string;
  input: CredentialInputField;
  value: unknown;
  readOnly: boolean | undefined;
  onChange: (raw: boolean | string) => void;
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
 * Write-only credentials input for `payment-methods`. The typed values live only in this
 * component's state. They are checked against the method type's full credentials schema and, only
 * when they pass, sealed in the browser with the API's public key; only the sealed blob goes into
 * the form (`credentialsInput`), so neither Payload form state nor CMS ever holds the plaintext.
 */
export function CredentialsField({ path, field, sealPublicKey, methodTypes, readOnly }: CredentialsFieldProps) {
  const { setValue, showError, errorMessage } = useField<string | null>({ path });
  const type = useFormFields(([fields]) => fields.type?.value);
  const { savedDocumentData } = useDocumentInfo();
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [issues, setIssues] = useState<CredentialIssue[]>([]);
  const [replacing, setReplacing] = useState(false);
  const formType = useRef(type);
  const schema = typeof type === "string" ? methodTypes[type] : undefined;
  const hasCredentials = hasStoredCredentials(savedDocumentData, type);

  const reset = (markModified: boolean) => {
    setValues({});
    setIssues([]);
    setReplacing(false);
    setValue(null, !markModified);
  };

  useEffect(() => {
    // Runs only when the type changes; `reset` is recreated each render on purpose.
    if (type === formType.current) return;
    formType.current = type;
    reset(false);
  }, [type]);

  useEffect(() => {
    // A save stored (or kept) the credentials: the typed values are no longer needed.
    reset(false);
  }, [savedDocumentData]);

  if (!schema) return null;

  const change = (input: CredentialInputField, raw: boolean | string) => {
    const next = { ...values, [input.name]: readInputValue(input.kind, raw) };
    const sealed = sealCredentialInputs(next, schema, sealPublicKey);

    setValues(next);
    setIssues(sealed.status === "invalid" ? sealed.issues : []);
    setValue(sealed.status === "sealed" ? sealed.blob : sealed.status === "invalid" ? INVALID_CREDENTIALS_INPUT : null);
  };

  const label = typeof field.label === "string" ? field.label : "Credentials";
  const issuesOf = (name: string) => issues.filter((issue) => issue.path === name || issue.path.startsWith(`${name}.`));
  const otherIssues = issues.filter((issue) => !credentialInputs(schema).some((input) => issuesOf(input.name).includes(issue)));

  return (
    <div className="field-type payment-credentials-field">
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
          {credentialInputs(schema).map((input) => (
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
              {issuesOf(input.name).map((issue) => (
                <p key={issue.message} className="field-error">
                  {issue.message}
                </p>
              ))}
            </div>
          ))}
          {otherIssues.map((issue) => (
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
