interface AssistantSectionProps {
  onOpenConsole: () => void;
}

/**
 * The agent is the page's primary interface. The chat mounts into #agent-app through
 * ui/public/site.js and the copied runtime; the panels around it stay plain HTML so the
 * runtime can render into the slots before or after React updates.
 */
export function AssistantSection({ onOpenConsole }: AssistantSectionProps) {
  return (
    <section className="agent-chat panel" id="assistant" aria-labelledby="agent-heading">
      <div className="panel-heading">
        <div>
          <p className="section-kicker">Agent · primary interface</p>
          <h2 id="agent-heading">Ask SwitchProof to run the migration</h2>
        </div>
        <span className="pill info">Your own AI key</span>
      </div>
      <p className="agent-lede">
        The assistant is the front door to this page. Ask it to read the two demo desks, map the
        values you choose, exclude a record with your reason, stage the batch, finalise it after
        your confirmation and optionally notarise the proof. Every request goes through the same
        page operations as the Guided console&rsquo;s buttons. Nothing is staged or finalised
        without your confirmation.
      </p>
      <div className="assistant-shell">
        <p className="assistant-status" id="assistant-status" role="status">
          Connecting the page assistant… If this message stays, it could not load. The Guided
          console still runs the full migration without a key.
        </p>
        <div id="agent-app">
          <div data-ns-slot="header"></div>
          <div className="assistant-panels">
            <div data-ns-slot="chat"></div>
            <div data-ns-slot="agents"></div>
          </div>
          <div data-ns-slot="settings"></div>
        </div>
      </div>
      <div className="agent-chat-foot">
        <p className="fine-print">
          The key you enter in the assistant settings goes only to the AI router or provider you
          pick there. SwitchProof never sees it. No key? The Guided console runs the same six
          steps with plain buttons.
        </p>
        <button
          type="button"
          className="btn secondary small"
          data-testid="open-console"
          onClick={onOpenConsole}
        >
          Open the Guided console
        </button>
      </div>
    </section>
  );
}
