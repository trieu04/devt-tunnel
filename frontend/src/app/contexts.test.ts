import { describe, expect, it } from "vitest";
import { recentContexts } from "./ContextSwitcher";
import { connectionBannerText } from "./ConnectionBanner";
import { promptTitle } from "../PromptDialog";
import type { ContextsView } from "../../bindings/github.com/trieu04/devt-tunnel/internal/host/models";

const view = {
  active: "prod",
  state: "connected",
  recent: ["missing", "prod", "stage", "prod", "other"],
  contexts: [
    { name: "local", ssh: "", description: "", command: "", state: "connected" },
    { name: "prod", ssh: "prod-box", description: "", command: "", state: "connected" },
    { name: "stage", ssh: "stage-box", description: "", command: "", state: "unreachable" },
    { name: "other", ssh: "other-box", description: "", command: "", state: "connected" },
  ],
} as ContextsView;

describe("remote context helpers", () => {
  it("orders and filters recent contexts", () => {
    expect(recentContexts(view)).toEqual(["prod", "stage", "other"]);
  });

  it("describes connection states", () => {
    expect(connectionBannerText({ ...view, state: "connecting" } as ContextsView)).toContain("Connecting");
    expect(connectionBannerText({ ...view, state: "reconnecting" } as ContextsView)).toContain("Reconnecting");
    expect(connectionBannerText({ ...view, state: "incompatible" } as ContextsView)).toContain("incompatible");
  });

  it("labels control and tunnel prompts with context", () => {
    expect(
      promptTitle(
        { tunnelId: "ctx:prod", text: "Password:", kind: "password" } as never,
        [],
        "prod",
        view.contexts ?? [],
      ),
    ).toBe("prod (prod-box) asks");
    expect(
      promptTitle(
        { tunnelId: "db", text: "Password:", kind: "password" } as never,
        [{ tunnel: { id: "db", name: "Database" } } as never],
        "prod",
        view.contexts ?? [],
      ),
    ).toBe("Database on prod is asking");
  });
});
