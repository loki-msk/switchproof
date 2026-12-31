import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./App";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("SwitchProof root element is missing.");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// The optional BYOK assistant is a plain module in public/ (site.js) that the runtime
// boots into #agent-app once React has rendered it. It is loaded at runtime, not bundled,
// so its relative imports resolve against the deployed base path.
const assistantScript = `${import.meta.env.BASE_URL}site.js`;
void import(/* @vite-ignore */ assistantScript).catch((error: unknown) => {
  const status = document.querySelector("#assistant-status");
  if (status) {
    status.textContent =
      "The optional assistant could not load. The keyless migration console above still works without it.";
  }
  console.warn("Optional assistant did not load", error);
});
