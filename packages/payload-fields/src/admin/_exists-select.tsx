import { useTranslation } from "@payloadcms/ui";

/** The value of the condition `exists`: yes, no or nothing chosen yet. */
export function ExistsSelect ({ text, onEnter, }: { text: string, onEnter: (text: string) => void }) {
  const { t, } = useTranslation();

  return (
    <select
      aria-label={t("general:enterAValue")}
      className="condition-value-text"
      onChange={({ target, }) => onEnter(target.value)}
      value={text}
    >
      <option value="">{""}</option>
      <option value="true">{t("general:true")}</option>
      <option value="false">{t("general:false")}</option>
    </select>
  );
}
