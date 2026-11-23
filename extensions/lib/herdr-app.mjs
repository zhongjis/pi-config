/** Plain-Node boundary shared by extensions and the standalone graph viewer. */
export function parseHerdrAppPanes(stdout) {
  let layout;
  try {
    layout = JSON.parse(stdout);
  } catch (error) {
    if (error instanceof SyntaxError) return undefined;
    throw error;
  }
  if (!layout || !Array.isArray(layout.spaces)) return undefined;
  const panes = [];
  for (const space of layout.spaces) {
    if (!space || !Array.isArray(space.tabs)) return undefined;
    for (const tab of space.tabs) {
      if (!tab || typeof tab.id !== "string" || !tab.id || typeof tab.name !== "string" || !Array.isArray(tab.terminals)) return undefined;
      for (const terminal of tab.terminals) {
        if (!terminal || typeof terminal.terminal !== "string" || !terminal.terminal || typeof terminal.pane !== "string" || !terminal.pane) return undefined;
        panes.push({ terminalId: terminal.terminal, paneId: terminal.pane, tabId: tab.id, tabName: tab.name, app: typeof terminal.app === "string" ? terminal.app : undefined });
      }
    }
  }
  return panes;
}

export async function readHerdrAppPanes(exec) {
  const result = await exec("herdr-app", ["ls"], { timeout: 3000 });
  return result.code === 0 ? parseHerdrAppPanes(result.stdout) : undefined;
}

export async function resolveHerdrAppTerminal(exec, terminalId) {
  const matches = (await readHerdrAppPanes(exec))?.filter(pane => pane.terminalId === terminalId);
  return matches?.length === 1 ? matches[0] : undefined;
}

export async function resolveHerdrAppPaneName(exec, terminalId) {
  // ponytail: read herdr-app's own document because `herdr-app ls` omits pane names; use ls once it exposes them.
  const request = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "doc.get", params: { name: "herdr-app" } });
  const result = await exec("sh", ["-c", 'printf "%s\\n" "$1" | hc connect', "sh", request], { timeout: 3000 });
  if (result.code !== 0) return undefined;
  let response;
  try {
    response = JSON.parse(result.stdout);
  } catch (error) {
    if (error instanceof SyntaxError) return undefined;
    throw error;
  }
  if (!Array.isArray(response?.result?.value?.spaces)) return undefined;
  const pending = [...response.result.value.spaces];
  const matches = [];
  while (pending.length) {
    const node = pending.pop();
    if (!node || typeof node !== "object") continue;
    if (node.type === "block" && node.content?.terminal === terminalId) {
      if (typeof node.id !== "string" || !node.id || (node.title !== undefined && typeof node.title !== "string")) return undefined;
      matches.push({ paneId: node.id, name: node.title });
    }
    pending.push(...Object.values(node));
  }
  return matches.length === 1 ? matches[0] : undefined;
}

export function parseHerdrAppSplit(stdout) {
  let result;
  try {
    result = JSON.parse(stdout);
  } catch (error) {
    if (error instanceof SyntaxError) return undefined;
    throw error;
  }
  return result && typeof result.pane === "string" && result.pane && typeof result.terminal === "string" && result.terminal
    ? { paneId: result.pane, terminalId: result.terminal } : undefined;
}

/** Positional shell arguments keep cwd and program arguments out of shell source. */
export function herdrAppArgv(cwd, argv) {
  return ["sh", "-c", 'cd -- "$1" && shift && exec "$@"', "pi-pane", cwd, ...argv];
}

export const GRAPH_OWNER_LABEL = "pi.graph-owner";

export async function isHerdrAppPaneOwned(exec, paneId, sentinel) {
  const matches = (await readHerdrAppPanes(exec))?.filter(pane => pane.paneId === paneId);
  if (matches?.length !== 1) return false;
  const terminalId = matches[0].terminalId;
  const result = await exec("hc", ["get", terminalId, "--json"], { timeout: 3000 });
  if (result.code !== 0) return false;
  try {
    const terminal = JSON.parse(result.stdout);
    return terminal?.address === terminalId && terminal.state === "live" && terminal.labels?.[GRAPH_OWNER_LABEL] === sentinel;
  } catch (error) {
    if (error instanceof SyntaxError) return false;
    throw error;
  }
}
