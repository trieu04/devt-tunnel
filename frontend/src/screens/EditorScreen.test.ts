import { describe, expect, it } from "vitest";
import { TunnelType } from "../../bindings/github.com/trieu04/devt-tunnel/internal/core/model/models";
import {
  defaultName,
  detectCommandType,
  missingFields,
  normalizeCommandDashes,
  shortEndpoint,
  uniqueName,
} from "./EditorScreen";

describe("normalizeCommandDashes", () => {
  it("restores command flags changed by macOS Smart Dashes", () => {
    expect(normalizeCommandDashes("cloudflared tunnel —url http://localhost:3000")).toBe(
      "cloudflared tunnel --url http://localhost:3000",
    );
    expect(normalizeCommandDashes("ngrok http 3000 –domain example.com")).toBe("ngrok http 3000 --domain example.com");
  });
});

describe("detectCommandType", () => {
  it.each([
    ["ssh", TunnelType.TypeSSH],
    ["$ ssh ", TunnelType.TypeSSH],
    ["/usr/local/bin/cloudflared", TunnelType.TypeCloudflared],
    ["ngrok", TunnelType.TypeNgrok],
  ])("detects %s before the command is complete", (command, expected) => {
    expect(detectCommandType(command)).toBe(expected);
  });

  it("waits until the executable name is complete", () => {
    expect(detectCommandType("ss")).toBeUndefined();
    expect(detectCommandType("cloudflare")).toBeUndefined();
  });
});

describe("missingFields", () => {
  it("names the empty required fields of a fresh SSH draft, but not Name", () => {
    const draft = { id: "", name: "", type: TunnelType.TypeSSH, ssh: { host: "" }, forwards: [] };
    expect(missingFields(draft as never)).toEqual(["SSH host"]);
  });
  it("is empty once a command tunnel has a name and a command line", () => {
    const draft = { id: "", name: "web", type: TunnelType.TypeCommand, command: { line: "pnpm dev" } };
    expect(missingFields(draft as never)).toEqual([]);
  });
});

describe("defaultName", () => {
  it("names a tunnel after what it connects", () => {
    expect(
      defaultName({ type: TunnelType.TypeSSH, ssh: { host: "gsk1" }, forwards: [{ bind: "127.0.0.1:8080" }] } as never),
    ).toBe("gsk1 8080");
    expect(defaultName({ type: TunnelType.TypeNgrok, ngrok: { addr: "localhost:3000" } } as never)).toBe("ngrok 3000");
    expect(
      defaultName({
        type: TunnelType.TypeCommand,
        command: { line: "/usr/local/bin/uv run editor/server.py --x" },
      } as never),
    ).toBe("uv run server.py");
    expect(
      defaultName({ type: TunnelType.TypeCloudflared, cloudflared: { url: "http://127.0.0.1:3000" } } as never),
    ).toBe("cloudflared 3000");
    expect(defaultName({ type: TunnelType.TypeNgrok, ngrok: { addr: "https://app.local" } } as never)).toBe(
      "ngrok app.local",
    );
  });
  it("falls back to the type when nothing is filled in", () => {
    expect(defaultName({ type: TunnelType.TypeSSH, ssh: {} } as never)).toBe("SSH tunnel");
    expect(defaultName({ type: TunnelType.TypeCommand, command: { line: "" } } as never)).toBe("Command");
  });
});

describe("shortEndpoint", () => {
  it("keeps the port, else the host", () => {
    expect(shortEndpoint("http://127.0.0.1:3000")).toBe("3000");
    expect(shortEndpoint("localhost:8080")).toBe("8080");
    expect(shortEndpoint("3000")).toBe("3000");
    expect(shortEndpoint("https://app.example.com/x")).toBe("app.example.com");
  });
});

describe("uniqueName", () => {
  it("numbers a name that is already taken", () => {
    expect(uniqueName("gsk1 8080", ["other"])).toBe("gsk1 8080");
    expect(uniqueName("gsk1 8080", ["GSK1 8080", "gsk1 8080 2"])).toBe("gsk1 8080 3");
  });
});
