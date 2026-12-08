import { ReactNode, useEffect, useRef, useState } from "react";

/** The line under the screen title that says what a settings page is for. */
export function PageIntro({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="settings-intro">
      <p>{children}</p>
      {actions && <div className="actions">{actions}</div>}
    </div>
  );
}

/** A titled group of setting rows. */
export function SettingsSection({
  title,
  description,
  aside,
  children,
}: {
  title: string;
  description?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="settings-section">
      <header>
        <div>
          <h2>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        {aside}
      </header>
      <div className="settings-rows">{children}</div>
    </section>
  );
}

/** One setting: what it is on the left, its value and controls on the right. */
export function SettingRow({
  title,
  description,
  children,
  stacked = false,
}: {
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  /** Put the control under the text, for wide values such as paths. */
  stacked?: boolean;
}) {
  return (
    <div className={`setting-row ${stacked ? "setting-row-stacked" : ""}`}>
      <div className="setting-row-text">
        <div className="setting-row-title">{title}</div>
        {description && <div className="setting-row-description">{description}</div>}
      </div>
      {children !== undefined && <div className="setting-row-control">{children}</div>}
    </div>
  );
}

export type Tone = "ok" | "warning" | "error" | "neutral" | "info";

export function StatusPill({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`status-pill status-pill-${tone}`}>{children}</span>;
}

/** A short-lived confirmation such as "Copied", cleared after a few seconds. */
export function useFlash(): [string, (message: string) => void] {
  const [message, setMessage] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  return [
    message,
    (next: string) => {
      clearTimeout(timer.current);
      setMessage(next);
      timer.current = setTimeout(() => setMessage(""), 2500);
    },
  ];
}

export function errorText(reason: unknown): string {
  return String(reason).replace(/^(Error:\s*)+/, "");
}

export async function copyText(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
}

/** "5 minutes ago", "3 days ago": the age of a moment, not its exact time. */
export function relativeTime(value: string, now: number): string {
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return value;
  const seconds = Math.round((time - now) / 1000);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31536000],
    ["month", 2592000],
    ["week", 604800],
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ];
  const format = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
  }
  return "just now";
}
