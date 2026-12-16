import { createContext, useContext, useState, type ReactNode } from "react";

export type SecretOption = { name: string; kind: string; state: string };

/** True once the person tried to save: every invalid field shows, touched or not. */
export const ShowAllErrors = createContext(false);

/** An empty required field is marked only after the person left it or tried to save, not on a fresh form. */
export function Field({
  label,
  children,
  invalid = false,
  full = false,
  hint,
}: {
  label: string;
  children: ReactNode;
  invalid?: boolean;
  /** Spans every column of a grid card. */
  full?: boolean;
  hint?: ReactNode;
}) {
  const showAll = useContext(ShowAllErrors);
  const [touched, setTouched] = useState(false);
  const shown = invalid && (touched || showAll);
  return (
    <label className={`field${full ? " full" : ""}${shown ? " field-invalid" : ""}`} onBlur={() => setTouched(true)}>
      <span className="field-label">
        {label}
        {shown && <span className="field-required"> · required</span>}
      </span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}
export function Toggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="check">
      <input type="checkbox" checked={value} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  );
}

export function SecretSelect({
  value,
  kind,
  secrets,
  emptyLabel,
  onChange,
}: {
  value: string;
  kind: string;
  secrets: SecretOption[];
  emptyLabel: string;
  onChange: (value: string) => void;
}) {
  const available = secrets.filter((secret) => secret.kind === kind);
  const missingCurrent = value && !available.some((secret) => secret.name === value);
  return (
    <select value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">{emptyLabel}</option>
      {missingCurrent && <option value={value}>{value} · not in Vault</option>}
      {available.map((secret) => (
        <option key={secret.name} value={secret.name}>
          {secret.name}
          {secret.state === "present" ? "" : ` · ${secret.state}`}
        </option>
      ))}
    </select>
  );
}
