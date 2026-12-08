export type ShortcutAction =
  "new" | "edit" | "paste" | "quick" | "filter" | "toggle" | "up" | "down" | "quit" | "save" | "saveStart" | "settings";

export type ShortcutGroup = "Tunnel list" | "Editor" | "App";

export const SHORTCUT_GROUPS: ShortcutGroup[] = ["Tunnel list", "Editor", "App"];

export const SHORTCUTS: {
  action: ShortcutAction;
  mac: string;
  other: string;
  label: string;
  group: ShortcutGroup;
  /** The accelerator it is, in the global shortcut's terms, so a global one can be checked against it. */
  accel?: string;
}[] = [
  { action: "new", mac: "⌘N", other: "Ctrl+N", label: "New tunnel", group: "Tunnel list", accel: "CmdOrCtrl+N" },
  {
    action: "edit",
    mac: "⌘E",
    other: "Ctrl+E",
    label: "Edit selected tunnel",
    group: "Tunnel list",
    accel: "CmdOrCtrl+E",
  },
  {
    action: "paste",
    mac: "⌘⇧V",
    other: "Ctrl+Shift+V",
    label: "Create from pasted command",
    group: "Tunnel list",
    accel: "CmdOrCtrl+Shift+V",
  },
  {
    action: "filter",
    mac: "⌘F",
    other: "Ctrl+F",
    label: "Filter the tunnel list",
    group: "Tunnel list",
    accel: "CmdOrCtrl+F",
  },
  {
    action: "toggle",
    mac: "⌘↵",
    other: "Ctrl+Enter",
    label: "Start or stop selected",
    group: "Tunnel list",
    accel: "CmdOrCtrl+Return",
  },
  { action: "up", mac: "↑ ↓", other: "↑ ↓", label: "Move the selection", group: "Tunnel list" },
  { action: "save", mac: "⌘S", other: "Ctrl+S", label: "Save", group: "Editor", accel: "CmdOrCtrl+S" },
  {
    action: "saveStart",
    mac: "⌘⇧S",
    other: "Ctrl+Shift+S",
    label: "Save and start",
    group: "Editor",
    accel: "CmdOrCtrl+Shift+S",
  },
  { action: "quick", mac: "⌘K", other: "Ctrl+K", label: "Quick launch", group: "App", accel: "CmdOrCtrl+K" },
  { action: "settings", mac: "⌘,", other: "Ctrl+,", label: "Settings", group: "App", accel: "CmdOrCtrl+," },
  { action: "quit", mac: "⌘Q", other: "Ctrl+Q", label: "Stop all and quit", group: "App", accel: "CmdOrCtrl+Q" },
];

export function shortcutAction(
  event: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "shiftKey" | "target">,
  mac: boolean,
): ShortcutAction | null {
  const modifier = mac ? event.metaKey : event.ctrlKey;
  const key = event.key.toLowerCase();
  if (!modifier && (key === "arrowup" || key === "arrowdown")) return key === "arrowup" ? "up" : "down";
  if (!modifier) return null;
  if (key === "n") return "new";
  if (key === "e") return "edit";
  if (key === "v" && event.shiftKey) return "paste";
  if (key === "k") return "quick";
  if (key === "f") return "filter";
  if (key === "enter") return "toggle";
  if (key === "q") return "quit";
  if (key === ",") return "settings";
  if (key === "s") return event.shiftKey ? "saveStart" : "save";
  return null;
}

/** The global quick-launch shortcut used when none is set; mirrors defaultShortcut in the desktop host. */
export function defaultGlobalShortcut(mac: boolean): string {
  return mac ? "Alt+Space" : "Ctrl+Alt+Space";
}

const CODE_KEYS: Record<string, string> = {
  Space: "Space",
  Enter: "Return",
  NumpadEnter: "Return",
  Tab: "Tab",
  Backspace: "Backspace",
  Delete: "Delete",
  Home: "Home",
  End: "End",
  PageUp: "Page Up",
  PageDown: "Page Down",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  Minus: "-",
  Equal: "=",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  BracketLeft: "[",
  BracketRight: "]",
  Backquote: "`",
};

const MODIFIER_CODES = /^(Shift|Control|Alt|Meta|OS)(Left|Right)?$/;

export type RecordedShortcut = { accel: string } | { error: string } | null;

/**
 * Turns a key press into an accelerator the desktop host can register, such as
 * "Cmd+Shift+K". It reads the physical key, so Option on macOS does not turn K
 * into a symbol. Returns null while only modifiers are held.
 */
export function acceleratorFromEvent(
  event: Pick<KeyboardEvent, "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">,
  mac: boolean,
): RecordedShortcut {
  if (MODIFIER_CODES.test(event.code)) return null;
  let key = CODE_KEYS[event.code];
  if (!key) {
    const letter = /^Key([A-Z])$/.exec(event.code);
    const digit = /^(?:Digit|Numpad)([0-9])$/.exec(event.code);
    const fn = /^F([1-9]|1[0-9]|2[0-4])$/.exec(event.code);
    key = letter?.[1] ?? digit?.[1] ?? (fn ? `F${fn[1]}` : "");
  }
  if (!key) return { error: "That key cannot be used in a shortcut." };
  const modifiers: string[] = [];
  if (mac) {
    if (event.metaKey) modifiers.push("Cmd");
    if (event.ctrlKey) modifiers.push("Ctrl");
  } else {
    if (event.ctrlKey) modifiers.push("Ctrl");
  }
  if (event.altKey) modifiers.push("Alt");
  if (event.shiftKey) modifiers.push("Shift");
  if (!mac && event.metaKey) modifiers.push("Super");
  const strong = modifiers.filter((modifier) => modifier !== "Shift");
  if (!strong.length && !key.startsWith("F"))
    return { error: `Hold ${mac ? "⌘, ⌃ or ⌥" : "Ctrl, Alt or Super"} with the key so typing is not taken over.` };
  return { accel: [...modifiers, key].join("+") };
}

type Parsed = { modifiers: string[]; key: string };

function parseAccelerator(accel: string, mac: boolean): Parsed {
  const parts = accel.split("+").filter(Boolean);
  if (accel.endsWith("++")) parts.push("+");
  const key = (parts.pop() ?? "").toLowerCase();
  const modifiers = parts
    .map((part) => {
      const name = part.toLowerCase();
      if (name === "cmdorctrl") return mac ? "cmd" : "ctrl";
      if (name === "command") return "cmd";
      if (name === "option" || name === "optionoralt") return "alt";
      if (!mac && name === "cmd") return "ctrl";
      if (mac && name === "super") return "cmd";
      return name;
    })
    .sort();
  return { modifiers, key: key === "enter" ? "return" : key === "plus" ? "+" : key };
}

/** The in-app shortcut a global accelerator would take over while the window has focus, if any. */
export function appShortcutConflict(accel: string, mac: boolean): (typeof SHORTCUTS)[number] | null {
  if (!accel) return null;
  const wanted = parseAccelerator(accel, mac);
  return (
    SHORTCUTS.find((shortcut) => {
      if (!shortcut.accel) return false;
      const parsed = parseAccelerator(shortcut.accel, mac);
      return parsed.key === wanted.key && parsed.modifiers.join() === wanted.modifiers.join();
    }) ?? null
  );
}

const MAC_SYMBOLS: Record<string, string> = {
  cmd: "⌘",
  command: "⌘",
  cmdorctrl: "⌘",
  super: "⌘",
  ctrl: "⌃",
  alt: "⌥",
  option: "⌥",
  optionoralt: "⌥",
  shift: "⇧",
};

/** Splits an accelerator into the keycaps to show: ["⌥", "Space"] on macOS, ["Ctrl", "Alt", "Space"] elsewhere. */
export function acceleratorKeys(accel: string, mac: boolean): string[] {
  if (!accel) return [];
  const parts = accel.split("+").filter(Boolean);
  if (accel.endsWith("++")) parts.push("+");
  const order = ["ctrl", "alt", "option", "optionoralt", "shift", "cmd", "command", "cmdorctrl", "super"];
  const key = parts.pop() ?? "";
  const modifiers = [...parts].sort((a, b) => order.indexOf(a.toLowerCase()) - order.indexOf(b.toLowerCase()));
  const label = (value: string) => {
    const lower = value.toLowerCase();
    if (mac && MAC_SYMBOLS[lower]) return MAC_SYMBOLS[lower];
    if (lower === "cmdorctrl" || lower === "cmd" || lower === "command") return mac ? "⌘" : "Ctrl";
    if (lower === "optionoralt" || lower === "option") return "Alt";
    if (lower === "super") return mac ? "⌘" : "Super";
    if (lower === "return" || lower === "enter") return mac ? "↩" : "Enter";
    if (lower === "plus") return "+";
    if (lower.length === 1) return value.toUpperCase();
    return value.charAt(0).toUpperCase() + value.slice(1);
  };
  return [...modifiers, key].map(label);
}
