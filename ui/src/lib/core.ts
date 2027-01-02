// Wires the shared console core to the React console's peers and desk bridge.
//
// The React Guided console calls the same console-core operations as the agent's
// website_* actions. This module is imported once by the React entry point; the
// esbuild-built action bundle has its own wiring in ui/agent/site-actions.ts.
// Both copies share browser state through localStorage and the CONSOLE_EVENT.

import { configureConsoleCore } from "./console-core";
import { callRead, callWrite, installActionWindowPrompt } from "./bridge";
import { getPeers } from "./peers";

let configured = false;

export function ensureCoreConfigured(): void {
  if (configured) return;
  configured = true;
  configureConsoleCore({
    peers: getPeers(),
    bridge: { callRead, callWrite },
  });
  installActionWindowPrompt();
}
