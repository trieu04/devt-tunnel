import { describe, expect, it } from "vitest";
import { contextFieldErrors, validateContextDraft } from "./ContextsSettings";

const context = (patch: Partial<{ name: string; ssh: string; command: string; description: string }> = {}) => ({
  name: "prod",
  ssh: "prod-box",
  command: "",
  description: "",
  ...patch,
});

describe("context form validation", () => {
  it("accepts aliases, ssh URLs, and absolute commands", () => {
    expect(validateContextDraft(context())).toBe("");
    expect(validateContextDraft(context({ ssh: "ssh://deploy@example.com:2222", command: "/opt/devt-tunnel" }))).toBe(
      "",
    );
  });

  it("rejects reserved names and argument-like destinations", () => {
    expect(validateContextDraft(context({ name: "local" }))).toContain("reserved");
    expect(validateContextDraft(context({ ssh: "-oProxyCommand=x" }))).toContain("valid SSH");
  });

  it("rejects shell syntax in commands", () => {
    expect(validateContextDraft(context({ command: "devt-tunnel --debug" }))).toContain("bare name");
    expect(validateContextDraft(context({ command: "opt/devt-tunnel" }))).toContain("absolute path");
  });
});

describe("context field errors", () => {
  it("reports each field on its own", () => {
    const errors = contextFieldErrors(context({ name: "Prod", ssh: "", command: "a b" }));
    expect(Object.keys(errors).sort()).toEqual(["command", "name", "ssh"]);
    expect(contextFieldErrors(context())).toEqual({});
  });
});
