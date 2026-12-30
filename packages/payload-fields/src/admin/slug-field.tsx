"use client";

import type { TextFieldClientProps } from "payload";

import {
  Button, FieldDescription, FieldError, FieldLabel, TextInput, useConfig, useField, useForm, useFormFields, useTranslation
} from "@payloadcms/ui";
import { type ChangeEvent, type MouseEvent, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import type { SlugFieldOptions } from "../slug/index.js";

import { resolveLanguage, t } from "../i18n/messages.js";
import { fieldLabel } from "../internal/field-label.js";
import { formatSlug } from "../slug/format-slug.js";
import { fieldBox } from "./_field-box.js";

type Props = { source: string, lockName: string, generator?: string, labels?: SlugFieldOptions["labels"] };

// The button that builds the slug takes the place of the one that opens it, so a double click would press both.
const DOUBLE_CLICK_MS = 500;

function slugOfSource (sourceValue: unknown): string {
  return typeof sourceValue === "string" ? formatSlug(sourceValue) : "";
}

/** What the endpoint answered, or an empty object when that is not its JSON, for example a page of a proxy. */
async function readAnswer (response: Response): Promise<{ slug?: unknown, message?: unknown }> {
  const answer = await response.json().catch(() => null) as { slug?: unknown, error?: { message?: unknown } } | null;

  return { slug: response.ok ? answer?.slug : undefined, message: answer?.error?.message, };
}

export const SlugFieldComponent = ({
  field, path: providedPath, source, lockName, generator, labels, readOnly: readOnlyProp,
}: TextFieldClientProps & Props) => {
  // Payload passes only the lock from the permissions as a prop.
  const readOnly = readOnlyProp || field.admin?.readOnly;
  const { i18n } = useTranslation();
  const lang = resolveLanguage(i18n.language);
  const { value, setValue, path, showError, errorMessage, disabled, } = useField<string | null>({ potentiallyStalePath: providedPath, });
  const { getDataByPath, dispatchFields, } = useForm();
  const { config, } = useConfig();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const openedAt = useRef(0);
  const chosenSlug = useRef<string | null>(null);
  const request = useRef<AbortController | null>(null);
  const place = useRef(path);
  const editing = open && !readOnly;
  const changeText = labels?.change?.[lang];
  const label = fieldLabel(field.label, i18n);
  const inputId = `field-${path.replace(/\./g, "__")}`;
  const lockPath = [...path.split(".").slice(0, -1), lockName].join(".");
  // A late autosave answer keeps the mark of the changed slug, a form that is filled again loses it.
  // Like the server: everything except false is an active lock.
  const lockedAfterChange = useFormFields(([fields]) => Boolean(fields[path]?.isModified) && fields[lockPath]?.value !== false);
  // A boolean, like the selector above: what somebody types in other fields changes nothing here.
  const nothingToBuild = useFormFields(([fields]) => editing && !slugOfSource(fields[source]?.value));

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  // The slug that somebody asked for has no place any more when the field is gone, locked, or in another row.
  useEffect(() => () => request.current?.abort(), [editing, path]);
  useEffect(() => { place.current = path; }, [path]);

  // After an unlock an old message would say nothing about the slug of that moment.
  if (failure !== null && !editing) setFailure(null);

  const changeSlug = useCallback((slug: string) => {
    chosenSlug.current = slug;
    // With an active lock the server would put the stored slug back.
    dispatchFields({ type: "UPDATE", path: lockPath, value: false, });
    // Last, because Payload protects only the last updated field from the answer of an autosave.
    setValue(slug);
  }, [dispatchFields, lockPath, setValue]);

  // The answer of an autosave that was sent before the change brings the active lock back, and the next save would
  // then lose the chosen slug. A layout effect repairs that before another save can read the form.
  useLayoutEffect(() => {
    if (lockedAfterChange && !readOnly && chosenSlug.current !== null && value === chosenSlug.current) changeSlug(chosenSlug.current);
  }, [changeSlug, lockedAfterChange, readOnly, value]);

  const requestSlug = async (sourceValue: string) => {
    const controller = new AbortController();
    const { signal, } = controller;
    const fail = (message: unknown) => {
      // Nobody waits for a slug in a field that is gone or locked. The field of a moved row is still there.
      if (signal.aborted && place.current === path) return;
      setFailure(typeof message === "string" && message ? message : t(lang, "slug.failed"));
    };

    request.current = controller;
    setBusy(true);
    setFailure(null);
    try {
      const response = await fetch(
        `${config.serverURL}${config.routes.api}/payload-fields/generate-slug`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json", },
          body: JSON.stringify({ generator, sourceValue, currentSlug: value ?? undefined, }),
          signal,
        }
      );
      const { slug, message, } = await readAnswer(response);

      if (!signal.aborted && typeof slug === "string" && slug) changeSlug(slug);
      else fail(message);
    } catch {
      // No answer at all. The person sees that here; a failure on the server is logged by the endpoint.
      fail(undefined);
    } finally { setBusy(false); }
  };

  const openInput = ({ timeStamp, }: MouseEvent) => {
    openedAt.current = timeStamp;
    setOpen(true);
  };

  const generate = ({ timeStamp, }: MouseEvent) => {
    if (timeStamp - openedAt.current < DOUBLE_CLICK_MS) return;
    const sourceValue: unknown = getDataByPath(source);
    const slug = slugOfSource(sourceValue);

    if (!slug) return;
    if (generator) void requestSlug(sourceValue as string);
    else changeSlug(slug);
  };

  return (
    <div {...fieldBox("slug-field-component", field.admin, showError)}>
      <FieldLabel htmlFor={inputId} label={field.label} localized={field.localized} path={path} required={field.required} />
      <FieldError message={errorMessage} path={path} showError={showError} />
      <div className="slug-field-component__control">
        {editing
          ? (
            <TextInput
              // Payload's input would show the message of FieldError a second time.
              Error={null}
              inputRef={inputRef as RefObject<HTMLInputElement>}
              onChange={(event: ChangeEvent<HTMLInputElement>) => {
                setFailure(null);
                changeSlug(event.target.value);
              }}
              path={path} placeholder={field.admin?.placeholder} readOnly={disabled || busy} showError={showError}
              value={value ?? ""}
            />
          )
          : <span className="slug-field-component__text" id={inputId}>{value || "—"}</span>}
        {!readOnly && (
          <Button
            // "Edit" alone does not say what it edits.
            aria-label={!editing && !changeText && label ? `${t(lang, "ui.edit")} ${label}` : undefined}
            buttonStyle="none" disabled={disabled || busy || nothingToBuild} onClick={editing ? generate : openInput}
            type="button"
          >
            {editing ? labels?.generate?.[lang] ?? t(lang, "ui.generateSlug") : changeText ?? t(lang, "ui.edit")}
          </Button>
        )}
      </div>
      {/* Payload hides its FieldError on a small screen. Below the button this moves neither the button nor the input. */}
      {failure !== null && <p className="slug-field-component__error" role="alert">{failure}</p>}
      <FieldDescription description={field.admin?.description} path={path} />
    </div>
  );
};
