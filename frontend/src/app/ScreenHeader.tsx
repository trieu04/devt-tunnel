import type { ReactNode } from "react";
import { AppLogo, BackGlyph } from "../parts";

/**
 * The header every screen but the tunnel list shares: logo, back, title. The logo
 * and the back arrow both lead home, through the screen's own leave check.
 */
export function ScreenHeader({ title, onHome, children }: { title: string; onHome: () => void; children?: ReactNode }) {
  return (
    <header className="screen-bar">
      <button type="button" className="logo-button" aria-label="Home" title="Home" onClick={onHome}>
        <AppLogo />
      </button>
      <button type="button" className="icon-back" aria-label="Back to tunnels" title="Back" onClick={onHome}>
        <BackGlyph />
      </button>
      <h1>{title}</h1>
      <div className="screen-bar-actions">{children}</div>
    </header>
  );
}
