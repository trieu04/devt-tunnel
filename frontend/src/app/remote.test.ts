import { describe, expect, it } from "vitest";
import { localOnlyProps, quitDescription } from "./remote";

describe("remote context UI helpers", () => {
  it("disables local-only controls with the required tooltip", () => {
    expect(localOnlyProps(true)).toEqual({ disabled: true, title: "Only available on Local" });
    expect(localOnlyProps(false)).toEqual({ disabled: false });
  });

  it("counts only Local tunnels and explains remote tunnels keep running", () => {
    expect(quitDescription(1, true)).toBe(
      "1 running tunnel on Local will be stopped. Tunnels on remote contexts keep running.",
    );
    expect(quitDescription(2, false)).toBe("2 running tunnels on Local will be stopped.");
  });
});
