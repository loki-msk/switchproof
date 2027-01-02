// Mounts the page assistant inside the SwitchProof React page.
// ui/index.html loads it with <script type="module" src="...site.js"></script>.
// The page needs the mount markup (#assistant-status and #agent-app with its data-ns-slot
// elements), which AssistantSection.tsx renders; the runtime fills those slots itself.
//
// This follows the toolkit's site.js pattern:
//   - the agent is the page's primary interface and calls the page's own website_* actions
//     (ui/public/site-actions.js), which run the same shared core as the Guided console;
//   - before an irreversible action (finalise_import, notarise_proof) the runtime calls
//     review(), which runs the site's read-only check and shows a dialog written for the
//     visitor. A refusal throws the site's reason, so no dialog opens and nothing runs;
//   - before a partner write (TargetSuite staging or finalising), the transport asks
//     for the partner's own window; the runtime's chat card (runtime/ui.js) shows that
//     request in the conversation, so site.js does not override it;
//   - partner site calls (SourceSuite, TargetSuite agents) keep the runtime's consent card.
//
// The page still works without an AI key: the keyless Guided console calls the same core.

import { reviewDetailsFor } from "./site-actions.js";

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
  /** The first chat message once the visitor has a key: what the assistant can do here. */
  static GREETING =
    "I can run this page's migration steps with you: read the two demo desks, map source values to destination values you choose, exclude a record with your reason, stage the batch on TargetSuite and finalise it after you confirm. I can also request an optional notary attestation for a finalised proof. Nothing is staged or finalised without asking you. No AI key? The Guided console runs the same steps with plain buttons.";

  /**
   * The confirmation dialog's words for each irreversible website action. The browser
   * asks here before the action runs; TargetSuite then asks again in its own window.
   */
  static DIALOGS = {
    finalise_import: {
      title: "Finalise this staged batch on TargetSuite?",
      sentence:
        "This makes the synthetic records live in the demo destination. TargetSuite opens its own window and asks you to confirm again before anything goes live. The action cannot be undone from this page.",
      confirm: "Continue to TargetSuite",
      decline: "Don't finalise",
    },
    notarise_proof: {
      title: "Send receipt metadata to the notary?",
      sentence:
        "SwitchProof sends only the pack, batch, mapping version, digests, record counts and this page's origin. No record content leaves this page. The notary returns a signed attestation that this browser checks before attaching it.",
      confirm: "Send metadata to notary",
      decline: "Don't notarise",
    },
  };

  /**
   * Boot the runtime and report the result in the status line.
   *
   * :return: The runtime engine, or null when boot failed.
   */
  static async start() {
    const app = await waitForElement("#agent-app", 15000);
    const status = await waitForElement("#assistant-status", 15000);
    if (!app) return null;
    const siteBase = new URL("./", import.meta.url).href;
    try {
      // Load the runtime here, so a missing or broken runtime is reported too.
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      AssistantMount.defaultReview = booted.engine.onActionConfirm;
      booted.engine.onActionConfirm = AssistantMount.review;
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;
      const needsKey = AssistantMount.needsKey(booted.engine);
      if (status) {
        status.textContent = needsKey
          ? "Assistant needs your AI provider key. Add it in AI model settings below. The Guided console runs the same steps without a key."
          : "Assistant connected to this page.";
      }
      if (!needsKey) {
        AssistantMount.greet();
      }
      return booted.engine;
    } catch (error) {
      if (status) {
        status.textContent =
          "The assistant could not load. You can still use the Guided console directly.";
      }
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  /**
   * Tell whether the chat needs the visitor's key before it can answer. This is the same
   * test as the runtime's "API key required" badge in runtime/ui.js.
   */
  static needsKey(engine) {
    return (
      !engine.mockLLM &&
      !engine.publisherFundedLLM &&
      (!engine.byokKey || engine.byokKey === "demo")
    );
  }

  /** Replace the runtime's general first chat message with GREETING. */
  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) {
      first.textContent = AssistantMount.GREETING;
    }
  }

  /**
   * Ask the visitor to confirm actions before they run. One of this page's irreversible
   * actions listed in DIALOGS gets this page's dialog. Anything else, such as a partner
   * site's action, gets the runtime's own dialog.
   *
   * :raises Error: The site's reason, when its own check refuses the action, or when a
   *   chat form bundles one of this page's DIALOGS actions with other actions.
   */
  static async review(items) {
    let confirmed = false;
    const pageOrigin = new URL(document.URL).origin;
    if (items.length > 1) {
      for (const item of items) {
        if (item.origin === pageOrigin && Object.hasOwn(AssistantMount.DIALOGS, item.action)) {
          throw new Error(
            `Nothing ran. "${AssistantMount.DIALOGS[item.action].confirm}" needs its own confirmation, so ask the assistant to do that on its own.`,
          );
        }
      }
    }
    const own = items.length === 1 && items[0].origin === pageOrigin;
    if (own && Object.hasOwn(AssistantMount.DIALOGS, items[0].action)) {
      const content = await AssistantMount.dialogContent(items[0]);
      if (content.refusal) {
        // A dialog would offer a button that cannot work. The runtime runs nothing
        // and gives the agent this reason as an "Error from tool" message.
        throw new Error(content.refusal);
      }
      confirmed = await new Promise(AssistantMount.openDialog.bind(null, content));
    } else {
      confirmed = await AssistantMount.defaultReview(items);
    }
    AssistantMount.keepFocusInChat();
    return confirmed;
  }

  /**
   * Ask the visitor, with the runtime's consent card, whether to contact a partner site.
   * Focus the card while it waits, then put focus back in the chat.
   */
  static async consent(info) {
    const answer = AssistantMount.defaultConsent(info);
    AssistantMount.focusConsentCard();
    const decision = await answer;
    AssistantMount.keepFocusInChat();
    return decision;
  }

  /** Name the newest consent card after its title, for screen readers. */
  static focusConsentCard() {
    const cards = document.querySelectorAll("#ns-msgs .ns-consent");
    const card = cards[cards.length - 1];
    const title = card ? card.querySelector(".ns-consent-title") : null;
    if (!title) {
      return;
    }
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", title.textContent);
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest("#agent-app")) {
      return;
    }
    title.tabIndex = -1;
    title.focus();
  }

  /** Work out what the dialog says for one action: DIALOGS words, readable details and exact call. */
  static async dialogContent(item) {
    let details = {};
    let refusal;
    try {
      const checked = (await AssistantMount.reviewDetails(item.action, item.arguments)) || {};
      if (checked.refusal) {
        refusal = checked.refusal;
      } else {
        details = checked;
      }
    } catch (error) {
      // The dialog then opens the exact call, and the visitor decides.
      console.error("Could not add details to the confirmation dialog", error);
    }
    return {
      ...AssistantMount.DIALOGS[item.action],
      details,
      refusal,
      exact: `${item.action} on ${item.origin} (${item.effect})\n${JSON.stringify(item.arguments, null, 2)}`,
    };
  }

  /**
   * Give the readable details of one irreversible action from the page's own read-only
   * check. When the check refuses the call, return {refusal: reason}, and review() opens
   * no dialog.
   */
  static async reviewDetails(action, args) {
    const checked = (await reviewDetailsFor(action, args)) || {};
    // The page check answers { refusal } or { details: { label: value } }.
    if (checked.refusal) return { refusal: checked.refusal };
    return checked.details || {};
  }

  /** Open the confirmation dialog: question, sentence, readable details, exact call, two buttons. */
  static openDialog(content, resolve) {
    const dialog = document.createElement("dialog");
    dialog.className = "assistant-review";
    dialog.setAttribute("aria-labelledby", "assistant-review-title");
    const heading = document.createElement("h2");
    heading.id = "assistant-review-title";
    heading.textContent = content.title;
    // Start on the heading, which Enter cannot activate, so a stray Enter confirms nothing.
    heading.tabIndex = -1;
    heading.autofocus = true;
    const sentence = document.createElement("p");
    sentence.textContent = content.sentence;
    dialog.append(heading, sentence);
    const exact = document.createElement("details");
    const exactLabel = document.createElement("summary");
    exactLabel.textContent = "Technical details";
    const exactText = document.createElement("pre");
    exactText.textContent = content.exact;
    exact.append(exactLabel, exactText);
    const entries = Object.entries(content.details);
    if (entries.length) {
      const list = document.createElement("dl");
      for (const [label, value] of entries) {
        const term = document.createElement("dt");
        term.textContent = label;
        const description = document.createElement("dd");
        description.textContent = String(value);
        list.append(term, description);
      }
      dialog.append(list);
    } else {
      // Without readable details, open the exact call, so the visitor still sees it.
      exact.open = true;
    }
    const confirmButton = document.createElement("button");
    confirmButton.textContent = content.confirm;
    confirmButton.addEventListener("click", dialog.close.bind(dialog, "confirm"));
    const declineButton = document.createElement("button");
    declineButton.className = "assistant-decline";
    declineButton.textContent = content.decline;
    declineButton.addEventListener("click", dialog.close.bind(dialog, "decline"));
    // Escape also closes the dialog, without "confirm".
    dialog.addEventListener("close", AssistantMount.finishDialog.bind(null, dialog, resolve));
    dialog.append(exact, confirmButton, declineButton);
    document.body.append(dialog);
    dialog.showModal();
  }

  /** Remove the closed dialog and report the visitor's choice. */
  static finishDialog(dialog, resolve) {
    dialog.remove();
    resolve(dialog.returnValue === "confirm");
  }

  /** Put focus back in the chat input when a dialog or the consent card left it on the body. */
  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }
}

// Boot only in a browser.
if (typeof window !== "undefined") {
  await AssistantMount.start();
}
