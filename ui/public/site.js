// Mounts the optional BYOK assistant inside the SwitchProof React console page.
// ui/index.html loads it with <script type="module" src="%BASE_URL%site.js"></script>.
// The page needs the mount markup (#assistant-status and #agent-app with its data-ns-slot
// elements), which AssistantSection.tsx renders; the runtime fills those slots itself.
//
// The full five-pack migration demo runs in the keyless console and never needs this
// assistant. This chat only works when the visitor adds their own AI provider key, and
// its only local tool is the read-only website_get_console_status action.

/** Wait for React to render the assistant mount, since module scripts run before React paints. */
function waitForElement(selector, timeoutMs) {
  const existing = document.querySelector(selector);
  if (existing) return Promise.resolve(existing);
  return new Promise((resolve) => {
    let timer = null;
    const observer = new MutationObserver(() => {
      const found = document.querySelector(selector);
      if (!found) return;
      observer.disconnect();
      if (timer !== null) clearTimeout(timer);
      resolve(found);
    });
    timer = setTimeout(() => {
      observer.disconnect();
      resolve(null);
    }, timeoutMs);
    observer.observe(document.documentElement, { childList: true, subtree: true });
  });
}

export class AssistantMount {
  static GREETING =
    "I can read this page's console status and explain what SwitchProof does. The keyless Migration console above runs the full five-pack demo with no AI key. I cannot stage, verify, approve, finalise or notarise anything from chat.";

  static async start() {
    const app = await waitForElement("#agent-app", 15000);
    const status = document.querySelector("#assistant-status");
    if (!app) return null;
    const siteBase = new URL("./", import.meta.url).href;
    try {
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      // Keep the runtime's consent card, then name it and focus its title so a screen
      // reader reads it and a stray Enter answers nothing.
      const defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = async (info) => {
        const answer = defaultConsent(info);
        AssistantMount.focusConsentCard();
        const decision = await answer;
        if (document.activeElement === document.body || document.activeElement === null) {
          document.querySelector("#ns-input")?.focus();
        }
        return decision;
      };
      const needsKey = AssistantMount.needsKey(booted.engine);
      if (status) {
        status.textContent = needsKey
          ? "Optional assistant ready: add your own AI provider key in AI model settings below. The keyless migration console above works without any key."
          : "Optional assistant connected to this page.";
      }
      if (!needsKey) AssistantMount.greet();
      return booted.engine;
    } catch (error) {
      if (status) {
        status.textContent =
          "The optional assistant could not load. The keyless migration console above still works without it.";
      }
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  /** Same test as the runtime's "API key required" badge: real model, not publisher-funded, no key. */
  static needsKey(engine) {
    return (
      !engine.mockLLM &&
      !engine.publisherFundedLLM &&
      (!engine.byokKey || engine.byokKey === "demo")
    );
  }

  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) first.textContent = AssistantMount.GREETING;
  }

  static focusConsentCard() {
    const cards = document.querySelectorAll("#ns-msgs .ns-consent");
    const card = cards[cards.length - 1];
    const title = card ? card.querySelector(".ns-consent-title") : null;
    if (!title) return;
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", title.textContent);
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest("#agent-app")) return;
    title.tabIndex = -1;
    title.focus();
  }
}

// Boot only in a browser.
if (typeof window !== "undefined") {
  await AssistantMount.start();
}
