import {
  cloneElement,
  isValidElement,
  useId,
  type ReactElement,
  type ReactNode,
} from "react";
export function Field({
  label,
  children,
  hint,
  issue,
  field,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
  issue?: string;
  field?: string;
}) {
  const id = useId();
  return (
    <label className="editor-field">
      <span id={id}>{label}</span>
      {isValidElement(children)
        ? cloneElement(children as ReactElement<Record<string, unknown>>, {
            "aria-labelledby": id,
            "aria-describedby": [hint && `${id}-hint`,issue && `${id}-error`].filter(Boolean).join(" ") || undefined,
            ...(field ? {"data-field":field,"aria-invalid":issue ? true : undefined} : {}),
          })
        : children}
      {hint && <small id={`${id}-hint`}>{hint}</small>}
      {issue && <small className="error" id={`${id}-error`}>{issue}</small>}
    </label>
  );
}
