export function AssistantSection() {
  return (
    <section className="assistant-section" id="assistant">
      <div className="wrap">
        <div className="section-heading">
          <p className="section-kicker">Optional</p>
          <h2>Ask the page with your own AI key</h2>
          <p>
            The migration console above works without any key or model. This extra chat uses the AI
            provider key you choose in its settings; the key stays in this browser tab and goes
            only to the router or provider you pick. It can read this page&rsquo;s console status and
            the public agent files; staging, verification, approval and finalisation stay in the
            console.
          </p>
        </div>
        <div className="assistant-shell">
          <p className="assistant-status" id="assistant-status" role="status">
            Connecting the optional assistant…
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
      </div>
    </section>
  );
}
