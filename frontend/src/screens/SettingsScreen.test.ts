import { describe, expect, it } from "vitest";
import { relativeTime } from "./SettingsScreen";

describe("relativeTime", () => {
  const now = Date.parse("2026-12-07T12:00:00Z");
  it("says how long ago, not the timestamp", () => {
    expect(relativeTime("2026-12-07T11:58:00Z", now)).toMatch(/2 minutes ago/);
    expect(relativeTime("2026-11-04T10:35:32Z", now)).toMatch(/month|weeks/);
    expect(relativeTime("2026-12-07T11:59:58Z", now)).toBe("just now");
  });
  it("keeps a value it cannot read", () => {
    expect(relativeTime("soon", now)).toBe("soon");
  });
});
