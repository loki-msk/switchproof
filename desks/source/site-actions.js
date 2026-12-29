// Registers SourceSuite's read-only site actions for the agent runtime when a chat
// assistant is mounted on this desk's own page. The build's bridge loads
// bridge/bridge-actions.js instead; both share the same implementation.
export { registerActions } from "./bridge/bridge-actions.js";
