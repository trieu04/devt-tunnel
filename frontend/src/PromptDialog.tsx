import { FormEvent, useEffect, useRef, useState } from "react";
import { Service, TunnelView } from "./api";
import type { PendingPrompt } from "../bindings/github.com/trieu04/devt-tunnel/internal/api";
import type { ContextView } from "../bindings/github.com/trieu04/devt-tunnel/internal/host/models";

export function promptTitle(
  prompt: PendingPrompt["prompt"],
  tunnels: TunnelView[],
  activeContext: string,
  contexts: ContextView[],
): string {
  if (prompt.tunnelId.startsWith("ctx:")) {
    const name = prompt.tunnelId.slice(4);
    const destination = contexts.find((context) => context.name === name)?.ssh;
    return `${name}${destination ? ` (${destination})` : ""} asks`;
  }
  const name = tunnels.find((t) => t.tunnel.id === prompt.tunnelId)?.tunnel.name ?? prompt.tunnelId;
  return activeContext === "local" ? `${name} is asking` : `${name} on ${activeContext} is asking`;
}

/** Shows ssh's own question. Host-key prompts stay visible as typed; everything else is hidden input. */
export function PromptDialog({
  prompts,
  tunnels,
  activeContext = "local",
  contexts = [],
}: {
  prompts: PendingPrompt[];
  tunnels: TunnelView[];
  activeContext?: string;
  contexts?: ContextView[];
}) {
  const current = prompts[0];
  const [value, setValue] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setValue("");
    input.current?.focus();
  }, [current?.id]);

  if (!current) return null;
  const { id, prompt } = current;
  const title = promptTitle(prompt, tunnels, activeContext, contexts);
  const isHostKey = prompt.kind === "host_key";

  const submit = (e: FormEvent) => {
    e.preventDefault();
    Service.AnswerPrompt(id, value, false);
  };

  return (
    <div className="overlay">
      <form className="dialog" role="dialog" aria-modal="true" aria-labelledby="prompt-title" onSubmit={submit}>
        <h1 id="prompt-title">{title}</h1>
        <label htmlFor="prompt-input" className="prompt-text mono">
          {prompt.text}
        </label>
        <input
          id="prompt-input"
          ref={input}
          type={isHostKey ? "text" : "password"}
          autoComplete="off"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <div className="dialog-actions">
          <button type="button" onClick={() => Service.AnswerPrompt(id, "", true)}>
            Cancel
          </button>
          <button type="submit" className="primary">
            Send
          </button>
        </div>
      </form>
    </div>
  );
}
