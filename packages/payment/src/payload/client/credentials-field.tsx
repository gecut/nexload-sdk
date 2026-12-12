import type { JSONFieldClientProps } from "payload";

import { Button, FieldDescription, FieldError, useField, useFormFields } from "@payloadcms/ui";
import { useEffect, useRef, useState } from "react";

import {
  type CredentialInputField,
  credentialsState,
  INCOMPLETE_CREDENTIALS,
  sealCredentialInputs,
  type SealPublicKey,
} from "./helpers.js";

export type CredentialsFieldProps = JSONFieldClientProps & {
  sealPublicKey: SealPublicKey;
  /** Credential keys per method type, built by the plugin from each descriptor's schema. */
  methodTypes: Record<string, CredentialInputField[]>;
};

/**
 * Write-only credentials input for `payment-methods`. The typed values live only in this
 * component's state; they are sealed in the browser with the API's public key and only the sealed
 * blob goes into the form (`credentialsInput`), so neither Payload form state nor CMS ever holds
 * the plaintext.
 */
export function CredentialsField({ path, field, sealPublicKey, methodTypes, readOnly }: CredentialsFieldProps) {
  const { setValue, showError, errorMessage } = useField<string | null>({ path });
  const type = useFormFields(([fields]) => fields.type?.value);
  const storedCredentials = useFormFields(([fields]) => fields.hasCredentials?.value) === true;
  const savedType = useRef(type);
  const [values, setValues] = useState<Record<string, string>>({});
  const [missing, setMissing] = useState<string[]>([]);
  const [replacing, setReplacing] = useState(false);
  const inputs = typeof type === "string" ? methodTypes[type] : undefined;
  // Credentials sealed for another type are cleared on save, so they do not count as set.
  const hasCredentials = storedCredentials && type === savedType.current;

  useEffect(() => {
    if (type === savedType.current) return;
    setValues({});
    setMissing([]);
    setReplacing(false);
    setValue(null, true);
  }, [type, setValue]);

  if (!inputs) return null;

  const discard = () => {
    setValues({});
    setMissing([]);
    setReplacing(false);
    setValue(null);
  };

  const change = (name: string, text: string) => {
    const next = { ...values, [name]: text };
    const sealed = sealCredentialInputs(next, inputs, sealPublicKey);

    setValues(next);
    setMissing(sealed.status === "incomplete" ? sealed.missing : []);
    setValue(sealed.status === "sealed" ? sealed.blob : sealed.status === "incomplete" ? INCOMPLETE_CREDENTIALS : null);
  };

  const label = typeof field.label === "string" ? field.label : "Credentials";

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
          {inputs.map((input) => (
            <div key={input.name} className="field-type text">
              <label className="field-label" htmlFor={`${path}-${input.name}`}>
                {input.name}
                {input.required ? <span className="required">*</span> : null}
              </label>
              <input
                id={`${path}-${input.name}`}
                type="password"
                autoComplete="new-password"
                spellCheck={false}
                readOnly={readOnly}
                value={values[input.name] ?? ""}
                onChange={(event) => change(input.name, event.target.value)}
              />
            </div>
          ))}
          {missing.length > 0 ? <p className="field-error">Required: {missing.join(", ")}</p> : null}
          {hasCredentials ? (
            <Button buttonStyle="secondary" size="small" onClick={discard}>
              Keep stored credentials
            </Button>
          ) : null}
        </div>
      )}
      <FieldDescription path={path} description={field.admin?.description} />
    </div>
  );
}
