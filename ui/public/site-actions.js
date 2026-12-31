// Registers SwitchProof's own read-only website action with the agent runtime.
// ui/public/agent-manifest.json loads this module through "actions.module". Only the names
// in "actions.agentTools" become model tools, called website_<name>.
//
// The action reads the deterministic React console's state from this origin's
// localStorage. It never writes, never contacts a demo desk or the notary, never returns
// record contents, and never sees an AI key.

const CONSOLE_KEY = "switchproof.console.v1";

// Public pack facts. The batch IDs match shared/packs.js and the React console.
const PACKS = [
  { packId: "support", name: "Support desk", batchId: "SUP-001" },
  { packId: "crm", name: "CRM", batchId: "CRM-001" },
  { packId: "invoicing", name: "Invoicing", batchId: "INV-001" },
  { packId: "projects", name: "Projects & tasks", batchId: "PRJ-001" },
  { packId: "ecommerce", name: "E-commerce catalog", batchId: "ECM-001" },
];

/** Read the console snapshot safely. Returns state: null when storage is unavailable or empty. */
function readConsoleSnapshot() {
  let raw = null;
  try {
    raw = localStorage.getItem(CONSOLE_KEY);
  } catch {
    return { available: false, state: null };
  }
  if (!raw) return { available: true, state: null };
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.version !== 1) return { available: true, state: null };
    return { available: true, state: parsed };
  } catch {
    return { available: true, state: null };
  }
}

function asObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

function summariseSession(pack, rawSession) {
  const session = asObject(rawSession);
  if (!session) {
    return {
      packId: pack.packId,
      name: pack.name,
      expectedBatchId: pack.batchId,
      started: false,
      summary: "Not started in the console yet.",
    };
  }

  const batch = asObject(session.batch);
  const rules = asObject(session.rules);
  const mapping = asObject(session.mapping);
  const draftMapping = asObject(session.draftMapping);
  const exclusionMap = asObject(session.exclusions) || {};
  const exclusions = Object.entries(exclusionMap).map(([key, reason]) => ({
    key,
    reason: String(reason),
  }));

  const staged = asObject(session.staged) && session.staged.ok
    ? {
        batchId: session.staged.batchId,
        mappingVersion: session.staged.mappingVersion,
        stagedCount: session.staged.stagedCount,
        stagedDigest: session.staged.stagedDigest,
        idempotencyKey: session.staged.idempotencyKey,
        idempotentReplay: Boolean(session.staged.idempotentReplay),
      }
    : null;

  const finalised = asObject(session.finalised) && session.finalised.ok
    ? {
        batchId: session.finalised.batchId,
        mappingVersion: session.finalised.mappingVersion,
        finalisedCount: session.finalised.finalisedCount,
        stagedDigest: session.finalised.stagedDigest,
        finalisationReceipt: session.finalised.finalisationReceipt,
        idempotentReplay: Boolean(session.finalised.idempotentReplay),
      }
    : null;

  const rawNotarisation = asObject(session.notarisation);
  let notarisation = null;
  if (rawNotarisation) {
    const attestation = asObject(rawNotarisation.attestation);
    const statement = attestation ? asObject(attestation.statement) : null;
    notarisation = rawNotarisation.ok && rawNotarisation.verified && attestation && statement
      ? {
          status: "verified in this browser",
          keyId: attestation.keyId,
          issuedAt: attestation.issuedAt,
          statementDigest: attestation.statementDigest,
          statement: {
            kind: statement.kind,
            packId: statement.packId,
            batchId: statement.batchId,
            mappingVersion: statement.mappingVersion,
            stagedDigest: statement.stagedDigest,
            finalisationReceipt: statement.finalisationReceipt,
            finalisedCount: statement.finalisedCount,
            excludedCount: statement.excludedCount,
            consoleOrigin: statement.consoleOrigin,
          },
        }
      : {
          status: "failed",
          reason: String(rawNotarisation.reason || "The notary did not return a verified attestation."),
          at: rawNotarisation.at || null,
        };
  }

  const summaryBits = [];
  summaryBits.push(batch ? `Source batch ${batch.batchId} read` : "no source batch read");
  summaryBits.push(rules ? `TargetSuite rules ${rules.rulesVersion || "read"}` : "no TargetSuite rules read");
  summaryBits.push(`mapping v${session.mappingVersion ?? 1} with ${exclusions.length} recorded exclusion(s)`);
  summaryBits.push(staged ? `staged ${staged.stagedCount} records (digest ${staged.stagedDigest})` : "not staged");
  summaryBits.push(finalised ? `finalised ${finalised.finalisedCount} records (receipt ${finalised.finalisationReceipt})` : "not finalised");
  if (notarisation) {
    summaryBits.push(
      notarisation.status === "verified in this browser"
        ? `notary attestation verified (key ${notarisation.keyId})`
        : "notary attestation not attached after a failed attempt",
    );
  } else {
    summaryBits.push("no notary attestation requested");
  }

  return {
    packId: pack.packId,
    name: pack.name,
    expectedBatchId: pack.batchId,
    started: true,
    source: batch
      ? {
          batchId: batch.batchId,
          sourceName: asObject(batch.source) ? batch.source.name : null,
          schemaVersion: asObject(batch.source) ? batch.source.schemaVersion : null,
          exportedAt: batch.exportedAt || null,
          counts: asObject(batch.counts) || {},
        }
      : null,
    rules: rules
      ? {
          desk: rules.desk || null,
          rulesVersion: rules.rulesVersion || null,
        }
      : null,
    mapping: mapping
      ? {
          version: session.mappingVersion ?? 1,
          saved: mapping,
          hasUnsavedDraft: JSON.stringify(draftMapping || {}) !== JSON.stringify(mapping),
        }
      : null,
    exclusions,
    staged,
    approvedForFinalise: Boolean(session.approved),
    finalised,
    notarisation,
    errors: {
      stageError: session.stageError || null,
      stageOutcomeUnknown: Boolean(session.stageUnknown),
      finaliseError: session.finaliseError || null,
      finaliseOutcomeUnknown: Boolean(session.finaliseUnknown),
    },
    summary: summaryBits.join("; ") + ".",
  };
}

function summarise(state) {
  if (!state) return "No pack has been started in the console yet on this page.";
  const sessions = asObject(state.sessions) || {};
  const lines = [];
  for (const pack of PACKS) {
    const session = sessions[pack.packId];
    if (!session) continue;
    lines.push(`${pack.name}: ${summariseSession(pack, session).summary}`);
  }
  return lines.length > 0 ? lines.join(" ") : "No pack has been started in the console yet on this page.";
}

class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.readStatusAction());
  }

  static readStatusAction() {
    return {
      name: "get_console_status",
      description:
        "Read what the SwitchProof demo is and the current status of the keyless migration console on this page, per pack: source batch read, TargetSuite rules read, mapping version and choices, recorded exclusions with reasons, staging receipt, whether the visitor approved finalisation, finalisation receipt, and the optional notary attestation (verified key id, time and statement digest, or the failure reason). It reads only; it never contacts a demo desk or the notary, never changes anything and never returns record contents. Call it before answering questions about the demo or the visitor's progress.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.readStatus,
    };
  }

  static readStatus() {
    const base = new URL("./", location.href).href;
    const snapshot = readConsoleSnapshot();
    const state = snapshot.state;
    const sessions = state ? asObject(state.sessions) || {} : {};
    const packs = PACKS.map((pack) => summariseSession(pack, sessions[pack.packId]));
    const startedPacks = packs.filter((pack) => pack.started).map((pack) => pack.packId);

    const consoleState = state
      ? {
          activePackId: state.activePackId || null,
          consent: {
            sourceDesk: Boolean(state.consent && state.consent.source),
            targetDesk: Boolean(state.consent && state.consent.target),
          },
          startedPacks,
          packs,
          recentLog: (Array.isArray(state.log) ? state.log : []).slice(-6).map((entry) => ({
            at: entry.at,
            desk: entry.desk,
            action: entry.action,
            outcome: entry.outcome,
            detail: entry.detail,
          })),
        }
      : null;

    return {
      ok: true,
      site: "SwitchProof (demo)",
      whatItIs:
        "SwitchProof is an independent, consent-gated migration-proof console for moving synthetic business data between two fictional demo platforms: SourceSuite (read-only source desk) and TargetSuite (destination desk). It has five domain packs: support desk, CRM, invoicing, projects and tasks, and e-commerce catalog.",
      syntheticData:
        "SourceSuite and TargetSuite are fictional demo platforms and every record is synthetic. Console state is kept in this browser's localStorage. The optional notary signs receipt metadata only, and a SwitchProof proof report is a browser-verified consistency record, not a third-party audit or compliance certificate.",
      packs: PACKS,
      noKeyPath:
        "The deterministic React console on this page runs the whole guided migration for all five packs without any AI key, model or account. This chat is optional and only works with the visitor's own AI provider key.",
      howToStart: `Open the Migration console section on this page (${base}#console), pick a pack and follow its steps.`,
      whatTheChatCanDo:
        "Read this page's console status and explain the demo from its tool result. It cannot stage, verify, approve, finalise, notarise or download a report, and it does not contact either demo desk or the notary.",
      consoleAvailable: snapshot.available,
      consoleStarted: Boolean(state) && startedPacks.length > 0,
      consoleSummary: summarise(state),
      console: consoleState,
    };
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
