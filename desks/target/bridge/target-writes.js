// Confirmation windows TargetSuite shows in its own popup for partner writes.
//
// No visitor details are collected: the request carries only batch metadata and synthetic
// records. The visitor confirms or cancels here, on TargetSuite's origin.

export class ConfirmWindow {
  static styles = `
    :root { color-scheme: light; }
    body { margin: 0; font: 15px/1.5 system-ui, sans-serif; color: #0f172a; background: #f8fafc; }
    header { background: #0f766e; color: #fff; padding: 12px 20px; font-weight: 700; }
    main { max-width: 580px; margin: 0 auto; padding: 24px 20px 40px; }
    h1 { font-size: 22px; margin: 0 0 8px; }
    .caller { color: #475569; margin: 0 0 16px; }
    .panel { background: #fff; border: 1px solid #cbd5e1; border-radius: 10px; padding: 14px 16px; margin: 14px 0; }
    .panel p { margin: 4px 0; overflow-wrap: anywhere; }
    .digest { font-family: ui-monospace, Consolas, monospace; font-size: 12px; }
    .note { color: #475569; font-size: 13px; }
    .actions { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 18px; }
    button { font: inherit; font-weight: 600; border-radius: 8px; padding: 10px 16px; cursor: pointer; border: 1px solid transparent; }
    button.primary { background: #0f766e; color: #fff; }
    button.secondary { background: #fff; color: #0f172a; border-color: #94a3b8; }
    .done { background: #ecfdf5; border-color: #10b981; }
  `;

  /** Render a confirmation view in this popup's document and wait for the visitor. */
  static show(options) {
    return new Promise((resolve) => {
      document.title = `TargetSuite — ${options.title}`;
      document.head.replaceChildren();
      const meta = document.createElement("meta");
      meta.setAttribute("charset", "utf-8");
      const style = document.createElement("style");
      style.textContent = ConfirmWindow.styles;
      document.head.append(meta, style);
      document.body.replaceChildren();

      const header = document.createElement("header");
      header.textContent = "TargetSuite (demo platform) — synthetic data only";
      const main = document.createElement("main");
      const h1 = document.createElement("h1");
      h1.textContent = options.heading;
      const caller = document.createElement("p");
      caller.className = "caller";
      caller.textContent = `Requested by the SwitchProof console on ${ConfirmWindow.hostOf(options.callerOrigin)}. Nothing happens until you confirm here.`;
      const panel = document.createElement("div");
      panel.className = "panel";
      for (const line of options.lines) {
        const p = document.createElement("p");
        p.textContent = line.text;
        if (line.className) p.className = line.className;
        panel.append(p);
      }
      const note = document.createElement("p");
      note.className = "note";
      note.textContent = options.note;
      const actions = document.createElement("div");
      actions.className = "actions";
      const confirm = document.createElement("button");
      confirm.type = "button";
      confirm.className = "primary";
      confirm.dataset.testid = "target-confirm";
      confirm.textContent = options.confirmLabel;
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "secondary";
      cancel.dataset.testid = "target-cancel";
      cancel.textContent = options.cancelLabel || "Cancel";
      let settled = false;
      confirm.addEventListener("click", () => {
        if (settled) return;
        settled = true;
        resolve({ confirmed: true });
      });
      cancel.addEventListener("click", () => {
        if (settled) return;
        settled = true;
        resolve({ confirmed: false });
      });
      actions.append(confirm, cancel);
      main.append(h1, caller, panel, note, actions);
      document.body.append(header, main);
    });
  }

  /** Show a short confirmation in this window after a change was made. */
  static done(title, lines) {
    document.head.replaceChildren();
    const meta = document.createElement("meta");
    meta.setAttribute("charset", "utf-8");
    const style = document.createElement("style");
    style.textContent = ConfirmWindow.styles;
    document.head.append(meta, style);
    document.body.replaceChildren();
    const header = document.createElement("header");
    header.textContent = "TargetSuite (demo platform) — synthetic data only";
    const main = document.createElement("main");
    const h1 = document.createElement("h1");
    h1.textContent = title;
    const panel = document.createElement("div");
    panel.className = "panel done";
    for (const line of lines) {
      const p = document.createElement("p");
      p.textContent = line;
      panel.append(p);
    }
    const note = document.createElement("p");
    note.className = "note";
    note.textContent = "You can close this window. The SwitchProof console has received the receipt.";
    main.append(h1, panel, note);
    document.body.append(header, main);
  }

  static hostOf(origin) {
    try {
      return new URL(origin).host;
    } catch {
      return "another site";
    }
  }
}
