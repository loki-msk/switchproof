// Calls to the two demo desks go through the copied agent runtime's ActionBridgeClient.
//
// Reads run in a hidden frame on the partner's origin. Writes and the irreversible
// finalise open a window on the partner's origin, where the visitor confirms in the
// partner's own UI. Nothing is sent before the visitor allows that origin on a consent card.

// @ts-ignore - copied runtime JavaScript
import { ActionBridgeClient, setActionWindowPrompt } from "../runtime/action-transport.js";
import type { PeerConfig } from "../types";

export interface ActionCall {
  name: string;
  args: Record<string, unknown>;
}

export interface ReadResults {
  catalog: { name: string; effect: string }[];
  results: Record<string, unknown>;
}

export class ActionCancelledError extends Error {
  constructor() {
    super("Action window cancelled; nothing was sent.");
    this.name = "ActionCancelledError";
  }
}

export function isUnknownOutcome(error: unknown): boolean {
  const text = String((error as Error)?.message || error);
  return /outcome unknown|Action bridge closed|timed out/i.test(text);
}

export function isCancellation(error: unknown): boolean {
  if (error instanceof ActionCancelledError) return true;
  return /Action window cancelled|action not started|User declined/i.test(String((error as Error)?.message || error));
}

export function errorText(error: unknown): string {
  return String((error as Error)?.message || error || "Unknown error");
}

/**
 * Install SwitchProof's own dialog before a partner write window opens.
 *
 * The copied runtime ships a generic prompt. This dialog names the partner origin and
 * explains that the partner asks for confirmation in its own window. The popup opens only
 * from the visitor's click. Cancel or Escape sends nothing.
 */
export function installActionWindowPrompt(): void {
  setActionWindowPrompt(
    (options: { url: string; origin: string; brand?: string; signal?: AbortSignal }) =>
      new Promise<Window>((resolve, reject) => {
        const { url, origin, brand, signal } = options;
        if (signal?.aborted) {
          reject(new ActionCancelledError());
          return;
        }
        const host = new URL(origin).host;
        const label = brand || host;
        const dialog = document.createElement("dialog");
        dialog.className = "sp-window-dialog";
        dialog.setAttribute("aria-labelledby", "sp-window-title");
        dialog.setAttribute("aria-describedby", "sp-window-text");

        const heading = document.createElement("h2");
        heading.id = "sp-window-title";
        heading.tabIndex = -1;
        heading.textContent = `Open ${label}'s own window`;

        const text = document.createElement("p");
        text.id = "sp-window-text";
        text.textContent = `SwitchProof is about to ask ${label} on ${host} to continue. ${label} opens its own window where you check the exact details and confirm or cancel. Nothing is written until you confirm there.`;

        const note = document.createElement("p");
        note.className = "sp-window-note";
        note.setAttribute("role", "alert");

        const actions = document.createElement("div");
        actions.className = "sp-window-actions";
        const open = document.createElement("button");
        open.type = "button";
        open.className = "btn primary";
        open.setAttribute("data-sp-window-open", "");
        open.textContent = `Open ${label} window`;
        const cancel = document.createElement("button");
        cancel.type = "button";
        cancel.className = "btn ghost";
        cancel.textContent = "Cancel - send nothing";

        let settled = false;
        const cleanup = () => {
          signal?.removeEventListener("abort", stop);
          if (dialog.open) dialog.close();
          dialog.remove();
        };
        const stop = () => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(new ActionCancelledError());
        };
        open.addEventListener("click", () => {
          const popup = window.open(url, "_blank", "popup,width=760,height=760");
          if (!popup) {
            note.textContent =
              "Your browser blocked the window. Allow popups for this page, then press the button again.";
            return;
          }
          settled = true;
          cleanup();
          resolve(popup);
        });
        cancel.addEventListener("click", stop);
        signal?.addEventListener("abort", stop, { once: true });
        dialog.addEventListener("cancel", (event) => {
          event.preventDefault();
          stop();
        });
        actions.append(open, cancel);
        dialog.append(heading, text, note, actions);
        document.body.append(dialog);
        dialog.showModal();
        // Start on the heading, which Enter cannot activate, so a stray Enter confirms nothing.
        heading.focus();
      }),
  );
}

function bridgeUrl(peer: PeerConfig): string {
  return `${peer.base}bridge/action-bridge.html`;
}

/** Run one or more read actions over a hidden bridge frame on the partner's origin. */
export async function callRead(peer: PeerConfig, actions: ActionCall[]): Promise<ReadResults> {
  const client = new ActionBridgeClient(bridgeUrl(peer), peer.brand);
  try {
    await client.connect(false);
    const catalog = (await client.request("catalog")) as { name: string; effect: string }[];
    if (!Array.isArray(catalog)) throw new Error(`${peer.label} returned an invalid action catalog.`);
    const results: Record<string, unknown> = {};
    for (const { name, args } of actions) {
      if (!catalog.some((entry) => entry.name === name)) {
        throw new Error(
          `The ${peer.label} bridge does not offer "${name}" to this origin. Check callerOrigins and the desk deployment.`,
        );
      }
      results[name] = await client.request("execute", {
        name,
        args,
        requestId: crypto.randomUUID(),
        slyData: {},
      });
    }
    return { catalog, results };
  } finally {
    client.dispose();
  }
}

/**
 * Run a write or irreversible action in a popup on the partner's origin.
 *
 * On a returned receipt the popup is left open so the visitor can read the partner's own
 * confirmation; the client disposes itself when that window is closed. On an error the
 * popup is closed and the error is rethrown for the caller to classify.
 */
export async function callWrite(peer: PeerConfig, name: string, args: Record<string, unknown>): Promise<unknown> {
  const client = new ActionBridgeClient(bridgeUrl(peer), peer.brand);
  try {
    await client.connect(true);
    return await client.request("execute", {
      name,
      args,
      requestId: crypto.randomUUID(),
      slyData: {},
    });
  } catch (error) {
    client.dispose();
    throw error;
  }
}
