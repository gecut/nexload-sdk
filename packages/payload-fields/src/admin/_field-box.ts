import type { CSSProperties } from "react";

type BoxOptions = { className?: string, style?: CSSProperties, width?: CSSProperties["width"] };

/** Class and style of the outer element. Payload does not export the function that its own fields use for the style. */
export function fieldBox (base: string, admin: BoxOptions | undefined, error: boolean): { className: string, style: CSSProperties } {
  const { className, style, width, } = admin ?? {};
  const size: Record<string, unknown> = width ? { "--field-width": width, } : { flex: "1 1 auto", };

  return {
    className: ["field-type", base, className, error && "error"].filter(Boolean).join(" "),
    style: { ...style, ...size, ...(style?.flex ? { flex: style.flex, } : {}), },
  };
}
