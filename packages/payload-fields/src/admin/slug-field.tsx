"use client";

import type { TextFieldClientProps } from "payload";

import {
  Button, FieldDescription, FieldError, FieldLabel, TextInput, useConfig, useField, useForm, useTranslation
} from "@payloadcms/ui";
import { type ChangeEvent, type RefObject, useEffect, useRef, useState } from "react";

import type { SlugFieldOptions } from "../slug";

import { resolveLanguage, t } from "../i18n/messages";
import { formatSlug } from "../slug/format-slug";

type Props = { source: string, lockName: string, generator?: string, labels?: SlugFieldOptions["labels"] };

export const SlugFieldComponent = ({
  field, path: providedPath, source, lockName, generator, labels, readOnly,
}: TextFieldClientProps & Props) => {
  const { i18n } = useTranslation();
  const lang = resolveLanguage(i18n.language);
  const { value, setValue, path, showError, errorMessage, disabled, } = useField<string | null>({ potentiallyStalePath: providedPath, });
  const { getDataByPath, dispatchFields, } = useForm();
  const { config, } = useConfig();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const editing = open && !readOnly;
  const inputId = `field-${path.replace(/\./g, "__")}`;
  const lockPath = [...path.split(".").slice(0, -1), lockName].join(".");

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  const changeSlug = (slug: string) => {
    // With an active lock the server would put the stored slug back.
    dispatchFields({ type: "UPDATE", path: lockPath, value: false, });
    // Last, because Payload protects only the last updated field from the answer of an autosave.
    setValue(slug);
  };

  const requestSlug = async (sourceValue: string) => {
    setBusy(true);
    try {
      const response = await fetch(
        `${config.serverURL}${config.routes.api}/payload-fields/generate-slug`, {
          method: "POST",
          headers: { "Content-Type": "application/json", },
          body: JSON.stringify({ generator, sourceValue, currentSlug: value ?? undefined, }),
        }
      );
      const payload = await response.json() as { slug?: string, error?: { message?: string } };

      if (!response.ok || typeof payload.slug !== "string") throw new Error(payload.error?.message ?? t(lang, "slug.failed"));
      changeSlug(payload.slug);
    } finally { setBusy(false); }
  };

  const generate = () => {
    const sourceValue: unknown = getDataByPath(source);
    const slug = typeof sourceValue === "string" ? formatSlug(sourceValue) : "";

    if (!slug) return;
    if (generator) void requestSlug(sourceValue as string);
    else changeSlug(slug);
  };

  return (
    <div className="field-type slug-field-component">
      <FieldLabel htmlFor={inputId} label={field.label} localized={field.localized} path={path} required={field.required} />
      <FieldError message={errorMessage} path={path} showError={showError} />
      <div>
        {editing
          ? (
            <TextInput
              // Payload's input would show the message of FieldError a second time.
              Error={null}
              inputRef={inputRef as RefObject<HTMLInputElement>}
              onChange={(event: ChangeEvent<HTMLInputElement>) => changeSlug(event.target.value)}
              path={path} readOnly={disabled || busy} showError={showError}
              value={value ?? ""}
            />
          )
          : <span className="slug-field-component__text" id={inputId}>{value || "—"}</span>}
        {!readOnly && (
          <Button
            buttonStyle="none" disabled={disabled || busy} onClick={editing ? generate : () => setOpen(true)}
            type="button"
          >
            {editing ? labels?.generate?.[lang] ?? t(lang, "ui.generateSlug") : labels?.change?.[lang] ?? t(lang, "ui.edit")}
          </Button>
        )}
      </div>
      <FieldDescription description={field.admin?.description} path={path} />
    </div>
  );
};
