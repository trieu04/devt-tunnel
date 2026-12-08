import { describe, expect, it } from "vitest";
import { acceleratorFromEvent, acceleratorKeys, appShortcutConflict, shortcutAction } from "./shortcuts";

describe("shortcutAction", () => {
  it("maps command on macOS and control elsewhere", () => {
    expect(shortcutAction({ key: "n", metaKey: true, ctrlKey: false, shiftKey: false, target: null }, true)).toBe(
      "new",
    );
    expect(shortcutAction({ key: "k", metaKey: false, ctrlKey: true, shiftKey: false, target: null }, false)).toBe(
      "quick",
    );
  });
  it("maps the list filter", () => {
    expect(shortcutAction({ key: "f", metaKey: true, ctrlKey: false, shiftKey: false, target: null }, true)).toBe(
      "filter",
    );
  });
  it("maps paste and toggle", () => {
    expect(shortcutAction({ key: "v", metaKey: true, ctrlKey: false, shiftKey: true, target: null }, true)).toBe(
      "paste",
    );
    expect(shortcutAction({ key: "Enter", metaKey: true, ctrlKey: false, shiftKey: false, target: null }, true)).toBe(
      "toggle",
    );
  });
});

const key = (code: string, mods: Partial<Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey", boolean>> = {}) => ({
  code,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

describe("acceleratorFromEvent", () => {
  it("records the physical key with its modifiers", () => {
    expect(acceleratorFromEvent(key("Space", { altKey: true }), true)).toEqual({ accel: "Alt+Space" });
    expect(acceleratorFromEvent(key("KeyK", { metaKey: true, shiftKey: true }), true)).toEqual({
      accel: "Cmd+Shift+K",
    });
    expect(acceleratorFromEvent(key("Digit1", { ctrlKey: true, altKey: true }), false)).toEqual({
      accel: "Ctrl+Alt+1",
    });
  });
  it("waits while only modifiers are held", () => {
    expect(acceleratorFromEvent(key("AltLeft", { altKey: true }), true)).toBeNull();
  });
  it("refuses keys that would take over typing", () => {
    expect(acceleratorFromEvent(key("KeyA"), true)).toHaveProperty("error");
    expect(acceleratorFromEvent(key("KeyA", { shiftKey: true }), false)).toHaveProperty("error");
    expect(acceleratorFromEvent(key("F5"), false)).toEqual({ accel: "F5" });
  });
});

describe("appShortcutConflict", () => {
  it("finds the in-app shortcut a global one would shadow", () => {
    expect(appShortcutConflict("Cmd+K", true)?.action).toBe("quick");
    expect(appShortcutConflict("Ctrl+Shift+V", false)?.action).toBe("paste");
    expect(appShortcutConflict("Ctrl+K", true)).toBeNull();
    expect(appShortcutConflict("Alt+Space", true)).toBeNull();
  });
});

describe("acceleratorKeys", () => {
  it("shows macOS symbols and plain names elsewhere", () => {
    expect(acceleratorKeys("Alt+Space", true)).toEqual(["⌥", "Space"]);
    expect(acceleratorKeys("Shift+Cmd+k", true)).toEqual(["⇧", "⌘", "K"]);
    expect(acceleratorKeys("Ctrl+Alt+Space", false)).toEqual(["Ctrl", "Alt", "Space"]);
  });
});
