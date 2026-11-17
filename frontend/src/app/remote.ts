export const ONLY_LOCAL_TITLE = "Only available on Local";

export function localOnlyProps(remote: boolean): { disabled: boolean; title?: string } {
  return remote ? { disabled: true, title: ONLY_LOCAL_TITLE } : { disabled: false };
}

export function quitDescription(count: number, hasRemoteContexts: boolean): string {
  const stopped = `${count} running ${count === 1 ? "tunnel" : "tunnels"} on Local will be stopped.`;
  return hasRemoteContexts ? `${stopped} Tunnels on remote contexts keep running.` : stopped;
}
