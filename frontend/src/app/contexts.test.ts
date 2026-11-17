import { describe, expect, it } from "vitest";
import { recentContexts } from "./ContextSwitcher";
import { connectionBannerText } from "./ConnectionBanner";
import { promptTitle } from "../PromptDialog";
import { pendingContextNames } from "./AppHeader";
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
    expect(
      connectionBannerText({
        ...view,
        state: "unreachable",
        contexts: view.contexts?.map((item) =>
          item.name === "prod" ? { ...item, commandNotFound: true, command: "/opt/devt-tunnel" } : item,
        ),
      } as ContextsView),
    ).toBe("/opt/devt-tunnel was not found on prod-box.");
  });

  it("maps pending prompts to their contexts", () => {
    expect(
      pendingContextNames({
        prompts: [
          { id: "local:p1", prompt: { tunnelId: "db" } },
          { id: "ctx:prod:p2", prompt: { tunnelId: "db" } },
          { id: "ctl:3", prompt: { tunnelId: "ctx:stage" } },
        ],
      } as never),
    ).toEqual(["local", "prod", "stage"]);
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
