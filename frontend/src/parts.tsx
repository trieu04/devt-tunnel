import { ReactNode, SyntheticEvent, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Forward } from "../bindings/github.com/trieu04/devt-tunnel/internal/core/model";
import { STATE_LABELS } from "./lib/filter";

/** The devT Tunnel mark: a tunnel with a gate, on a square tile that follows the theme. */
export function AppLogo({ size = 40 }: { size?: number }) {
  return (
    <svg className="app-logo" role="img" aria-label="devT Tunnel" width={size} height={size} viewBox="0 0 72 72">
      <rect className="app-logo-tile" x="0.5" y="0.5" width="71" height="71" />
      <path className="app-logo-ink" fillRule="evenodd" d="M19 19H53V53H19V19ZM25 25V47H47V25H25Z" />
      <path className="app-logo-ink" d="M11 33H19V39H11V33ZM53 33H61V39H53V33Z" />
      <path className="app-logo-gate" d="M30 25H36V47H30V25Z" />
    </svg>
  );
}

/** "devT Tunnel" set beside the mark, as in the brand lockup. */
export function Wordmark() {
  return (
    <span className="wordmark" aria-hidden="true">
      <span className="wordmark-strong">devT</span> Tunnel
    </span>
  );
}

export function SearchGlyph() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4-4" />
    </svg>
  );
}

export function PlusGlyph() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function ChevronGlyph({ expanded }: { expanded: boolean }) {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      className={expanded ? "chevron-expanded" : ""}
    >
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

export function CopyGlyph() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <rect x="9" y="9" width="11" height="11" />
      <path d="M5 15V4h11" />
    </svg>
  );
}

export function CheckGlyph() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  );
}

export function FolderGlyph() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M3 6h6l2 2h10v11H3z" />
    </svg>
  );
}

export function ExpandGlyph() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5M3 8l6-6M21 8l-6-6M3 16l6 6M21 16l-6 6" />
    </svg>
  );
}

export function DiagonalExpandGlyph() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M14 3h7v7M21 3l-7 7M10 21H3v-7M3 21l7-7" />
    </svg>
  );
}

export function DiagonalCollapseGlyph() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M21 3l-7 7M14 4v6h6M3 21l7-7M4 14h6v6" />
    </svg>
  );
}

export function MoreVerticalGlyph() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
      <circle cx="12" cy="5" r="1.75" />
      <circle cx="12" cy="12" r="1.75" />
      <circle cx="12" cy="19" r="1.75" />
    </svg>
  );
}

export function TrashGlyph() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6" />
    </svg>
  );
}

export function DownloadGlyph() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M12 3v12M7 10l5 5 5-5M5 21h14" />
    </svg>
  );
}

export function PlayGlyph() {
  return (
    <svg
      aria-hidden="true"
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
    >
      <path d="m7 4 13 8-13 8z" />
    </svg>
  );
}

export function StopGlyph() {
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
      <rect x="5" y="5" width="14" height="14" />
    </svg>
  );
}

export function SettingsGlyph() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-2.82 1.17V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0-1.17-2.82H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

/** Remote-connection glyph: a ">" over a "<", offset like a pair of brackets. */
export function RemoteGlyph() {
  return (
    <svg
      aria-hidden="true"
      className="remote-glyph"
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="square"
      strokeLinejoin="miter"
    >
      <path d="M3.5 2l4 4-4 4M12.5 6l-4 4 4 4" />
    </svg>
  );
}

export function BackGlyph() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M19 12H5M12 19l-7-7 7-7" />
    </svg>
  );
}

export function StateBadge({ state }: { state: string }) {
  return <span className={`state state-${state}`}>{STATE_LABELS[state] ?? state}</span>;
}

/** Every kind reads listen → target; the badge says which side listens. */
export function ForwardLine({ forward }: { forward: Forward }) {
  return (
    <div className="forward">
      <span className="badge">-{forward.kind}</span>
      <span className="mono">
        {forward.bind}
        {" → "}
        {forward.target || "SOCKS5"}
      </span>
    </div>
  );
}

/** Tooltip that does not depend on the webview showing native title text and is not clipped by the row. */
export function HoverTip({ className, lines, children }: { className?: string; lines: string[]; children: ReactNode }) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const show = (event: SyntheticEvent<HTMLElement>) => setAnchor(event.currentTarget.getBoundingClientRect());
  const hide = () => setAnchor(null);
  const above = anchor !== null && anchor.top > window.innerHeight / 2;
  return (
    <>
      <span
        className={className}
        tabIndex={0}
        aria-label={lines.join(", ")}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
      >
        {children}
      </span>
      {anchor &&
        createPortal(
          <div
            className="hover-tip"
            role="tooltip"
            style={{
              right: window.innerWidth - anchor.right,
              ...(above ? { bottom: window.innerHeight - anchor.top + 4 } : { top: anchor.bottom + 4 }),
            }}
          >
            {lines.map((line, index) => (
              <div key={index}>{line}</div>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}

function LineGlyph({ d }: { d: string }) {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={d} />
    </svg>
  );
}

export function CloseGlyph() {
  return <LineGlyph d="M6 6l12 12M18 6 6 18" />;
}

/** A disk: write the definition without starting it. */
export function SaveGlyph() {
  return <LineGlyph d="M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6" />;
}

export function EditGlyph() {
  return <LineGlyph d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />;
}

/** Two sheets with a plus: a new tunnel made from this one. */
export function DuplicateGlyph() {
  return <LineGlyph d="M8 8h12v12H8zM4 16V4h12M14 11v6M11 14h6" />;
}

export function RestartGlyph() {
  return <LineGlyph d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5" />;
}

/**
 * A folder with an arrow out of it: open in the OS's file manager.
 * Drawn on its own 20px grid at 1:1 so every stroke lands on whole pixels.
 */
export function OpenFolderGlyph() {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M10 16.25H3.75a1 1 0 0 1-1-1v-10.5a1 1 0 0 1 1-1h3.5l1.75 2h7.25a1 1 0 0 1 1 1V10" />
      <path d="M12.75 16.75l4.5-4.5M13.75 12.25h3.5v3.5" />
    </svg>
  );
}

/** Dark code with a copy icon in its corner that confirms the copy for a moment. */
export function CodeBlock({ text, dim, children }: { text: string; dim?: boolean; children: ReactNode }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <div className="code-block">
      <pre className={`mono command command-dark ${dim ? "dim" : ""}`}>{children}</pre>
      <button
        className="icon-button code-copy"
        aria-label={copied ? "Copied" : "Copy command"}
        title={copied ? "Copied" : "Copy command"}
        disabled={!text}
        onClick={() =>
          navigator.clipboard
            .writeText(text)
            .then(() => setCopied(true))
            .catch(() => undefined)
        }
      >
        {copied ? <CheckGlyph /> : <CopyGlyph />}
      </button>
    </div>
  );
}
