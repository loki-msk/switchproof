// Source for ui/public/site-actions.js. Build it from the repository root with:
//   npm run build:actions
//
// It registers SwitchProof's own website actions with the agent runtime. Every action
// calls the same shared core as the React Guided console (ui/src/lib/console-core.ts), so
// chat requests and page buttons follow one set of rules and one browser-local state.
//
// Staging and finalising call the two demo desks through their ActionBridgeClient
// bridges: staging opens TargetSuite's own confirmation window; finalising is a
// local-only irreversible action, so the runtime shows SwitchProof's dialog first and
// TargetSuite asks again in its own window. The public runtime transport is loaded by
// URL at call time so it shares module state with site.js and the runtime.

import type { PackId, PeerConfig, PersistedState } from "../src/types";
import {
  configureConsoleCore,
  excludeRecord,
  finaliseImport,
  inspectPack,
  readDesks,
  restoreRecord,
  reviewIrreversible,
  selectPack,
  setMappingConfirmed,
  stageImport,
  notariseProofAction,
  validationSummary,
  type ActionCall,
  type OpResult,
} from "../src/lib/console-core";
import { PACK_ID_LIST, getPackDefinition } from "../src/lib/shared";
import { loadState } from "../src/lib/storage";

// ------------------------------------------------------------------ peer URLs and bridge adapter

const local = location.protocol === "http:" && ["127.0.0.1", "localhost"].includes(location.hostname);
const withSlash = (value: string) => (value.endsWith("/") ? value : `${value}/`);

function peer(key: "source" | "target", label: string, brand: string, localUrl: string, prodUrl: string): PeerConfig {
  const base = withSlash(local ? localUrl : prodUrl);
  return { key, label, brand, origin: new URL(base).origin, base, local };
}

const sourcePeer = peer(
  "source",
  "SourceSuite (demo source desk)",
  "SourceSuite (demo platform)",
  "http://127.0.0.1:8091/",
  "https://switchproof-source.onrender.com/",
);
const targetPeer = peer(
  "target",
  "TargetSuite (demo destination desk)",
  "TargetSuite (demo destination platform)",
  "http://127.0.0.1:8092/",
  "https://switchproof-target.onrender.com/",
);
const notaryBase = withSlash(local ? "http://127.0.0.1:8093/" : "https://switchproof-notary.onrender.com/");
const notary = {
  label: "SwitchProof notary",
  origin: new URL(notaryBase).origin,
  base: notaryBase,
  local,
};

// Resolved at call time. A variable URL keeps the bundle from copying the transport:
// the browser loads the same ./runtime/action-transport.js module as site.js and the
// runtime, so its window prompt and module state are shared.
const TRANSPORT_URL = new URL("./runtime/action-transport.js", import.meta.url).href;

interface BridgeClient {
  connect(popup?: boolean): Promise<void>;
  request(type: string, payload?: Record<string, unknown>): Promise<unknown>;
  dispose(): void;
}

async function transport(): Promise<{ ActionBridgeClient: new (url: string, brand?: string) => BridgeClient }> {
  return (await import(/* @vite-ignore */ TRANSPORT_URL)) as {
    ActionBridgeClient: new (url: string, brand?: string) => BridgeClient;
  };
}

function bridgeUrl(peerConfig: PeerConfig): string {
  return `${peerConfig.base}bridge/action-bridge.html`;
}

const bridge = {
  async callRead(peerConfig: PeerConfig, actions: ActionCall[]) {
    const { ActionBridgeClient } = await transport();
    const client = new ActionBridgeClient(bridgeUrl(peerConfig), peerConfig.brand);
    try {
      await client.connect(false);
      const catalog = await client.request("catalog");
      if (!Array.isArray(catalog)) throw new Error(`${peerConfig.label} returned an invalid action catalog.`);
      const results: Record<string, unknown> = {};
      for (const { name, args } of actions) {
        if (!catalog.some((entry) => (entry as { name?: string })?.name === name)) {
          throw new Error(
            `The ${peerConfig.label} bridge does not offer "${name}" to this origin. Check callerOrigins and the desk deployment.`,
          );
        }
        results[name] = await client.request("execute", {
          name,
          args,
          requestId: crypto.randomUUID(),
          slyData: {},
        });
      }
      return { catalog: catalog as { name: string; effect: string }[], results };
    } finally {
      client.dispose();
    }
  },
  async callWrite(peerConfig: PeerConfig, name: string, args: Record<string, unknown>): Promise<unknown> {
    const { ActionBridgeClient } = await transport();
    const client = new ActionBridgeClient(bridgeUrl(peerConfig), peerConfig.brand);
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
  },
};

configureConsoleCore({ peers: { source: sourcePeer, target: targetPeer, notary, local }, bridge });

// ------------------------------------------------------------------ status and links

const partnerLinks = [
  {
    name: "SourceSuite (demo source desk)",
    href: new URL("sourcesuite-source", sourcePeer.base).href,
    role: "Partner agent for questions about SourceSuite's read-only synthetic batches.",
  },
  {
    name: "TargetSuite (demo destination desk)",
    href: new URL("targetsuite-target", targetPeer.base).href,
    role: "Partner agent for questions about TargetSuite's published import rules.",
  },
];

async function activeDetails(state: PersistedState, packId: PackId): Promise<Record<string, unknown>> {
  const inspected = await inspectPack(state, packId);
  const session = inspected.session;
  const finalised = session.finalised?.ok ? session.finalised : null;
  const notarisation = session.notarisation;
  const notarisedCurrent = Boolean(
    inspected.finalisedCurrent &&
      notarisation?.ok &&
      notarisation.verified &&
      notarisation.attestation?.statement?.finalisationReceipt === finalised?.finalisationReceipt,
  );
  return {
    packId,
    packName: inspected.pack.name,
    batchId: inspected.pack.batchId,
    mappingVersion: session.mappingVersion,
    phase: inspected.phase,
    status: inspected.label,
    nextStep: inspected.nextStep,
    hasBatch: Boolean(session.batch),
    hasRules: Boolean(session.rules),
    mapping: session.mapping ?? null,
    draftMapping: session.draftMapping ?? session.mapping ?? null,
    mappingReady: inspected.mappingReady,
    allowedMappingValues: inspected.allowedMappingValues,
    needsMapping: inspected.missingValues,
    exclusions: Object.entries(session.exclusions).map(([key, reason]) => ({ key, reason })),
    validation: validationSummary(inspected.validation),
    validationError: inspected.validationError,
    staged: session.staged?.ok
      ? {
          packId: session.staged.packId,
          batchId: session.staged.batchId,
          mappingVersion: session.staged.mappingVersion,
          stagedCount: session.staged.stagedCount,
          stagedDigest: session.staged.stagedDigest,
          idempotentReplay: Boolean(session.staged.idempotentReplay),
          current: inspected.stagedCurrent,
        }
      : null,
    stagedCurrent: inspected.stagedCurrent,
    verificationOk: Boolean(inspected.verification?.ok),
    verificationMismatch: inspected.verification?.mismatch ?? [],
    approved: Boolean(session.approved),
    finalised: finalised
      ? {
          packId: finalised.packId,
          batchId: finalised.batchId,
          mappingVersion: finalised.mappingVersion,
          finalisedCount: finalised.finalisedCount,
          stagedDigest: finalised.stagedDigest,
          finalisationReceipt: finalised.finalisationReceipt,
          idempotentReplay: Boolean(finalised.idempotentReplay),
          current: inspected.finalisedCurrent,
        }
      : null,
    finalisedCurrent: inspected.finalisedCurrent,
    notarised: notarisedCurrent,
    notarisation: notarisation
      ? notarisation.ok && notarisation.verified && notarisation.attestation
        ? {
            status: "verified in this browser",
            keyId: notarisation.attestation.keyId,
            issuedAt: notarisation.attestation.issuedAt,
            statementDigest: notarisation.attestation.statementDigest,
            finalisationReceipt: notarisation.attestation.statement.finalisationReceipt,
            current: notarisedCurrent,
          }
        : {
            status: "failed",
            reason: String(notarisation.reason || "The notary did not return a verified attestation."),
            at: notarisation.at ?? null,
          }
      : null,
    errors: {
      stageError: session.stageError || null,
      stageUnknown: Boolean(session.stageUnknown),
      finaliseError: session.finaliseError || null,
      finaliseUnknown: Boolean(session.finaliseUnknown),
    },
  };
}

async function buildStatus(): Promise<Record<string, unknown>> {
  const state = loadState();
  const active = await activeDetails(state, state.activePackId);
  const packs: Record<string, unknown>[] = [];
  for (const packId of PACK_ID_LIST) {
    const view = packId === state.activePackId ? null : await inspectPack(state, packId);
    if (view) {
      packs.push({
        packId,
        name: view.pack.name,
        batchId: view.pack.batchId,
        phase: view.phase,
        status: view.label,
        finalised: view.finalisedCurrent,
        notarised: view.notarisationCurrent,
      });
    } else {
      packs.push({
        packId,
        name: getPackDefinition(packId).name,
        batchId: getPackDefinition(packId).batchId,
        phase: active.phase,
        status: active.status,
        finalised: active.finalisedCurrent,
        notarised: active.notarised,
      });
    }
  }
  return {
    ok: true,
    site: "SwitchProof (demo)",
    whatItIs:
      "SwitchProof is an independent, consent-gated migration-proof layer between two fictional demo platforms: SourceSuite (read-only source desk) and TargetSuite (destination desk). Five synthetic packs ship: support desk, CRM, invoicing, projects and tasks, and e-commerce catalog.",
    syntheticData:
      "SourceSuite and TargetSuite are fictional demo platforms and every record is synthetic. Run state lives in this browser only. SwitchProof proof reports are browser-local consistency records, not third-party audits or compliance certificates.",
    packId: active.packId,
    packName: active.packName,
    batchId: active.batchId,
    mappingVersion: active.mappingVersion,
    version: state.rev,
    expectedVersion: state.rev,
    phase: active.phase,
    status: active.status,
    nextStep: active.nextStep,
    consent: {
      sourceSuite: state.consent.source,
      targetSuite: state.consent.target,
      note: "Reads from the demo desks require the visitor to turn on both permissions in the Permissions panel. Staging and finalising open TargetSuite's own confirmation window.",
    },
    active,
    packs,
    partnerLinks,
    noKeyPath:
      "The Guided console on this page runs the same operations with buttons and no AI key. Switch the page to Guided console.",
    workOrder:
      "1) website_get_status. 2) website_select_pack if needed. 3) website_read_desks. 4) Resolve each item in active.needsMapping with website_set_mapping, asking the visitor which destination value to use. 5) Resolve each named exception with website_exclude_record (ask the visitor for the reason) or website_restore_record. 6) website_stage_import. 7) Ask the visitor to confirm, then website_finalise_import. 8) Optionally website_notarise_proof. Every irreversible call takes the latest version from website_get_status.",
  };
}

// ------------------------------------------------------------------ actions

class SiteActions {
  static registerActions(actions: { register: (definition: Record<string, unknown>) => void }): void {
    actions.register(SiteActions.statusAction());
    actions.register(SiteActions.selectPackAction());
    actions.register(SiteActions.readDesksAction());
    actions.register(SiteActions.setMappingAction());
    actions.register(SiteActions.excludeAction());
    actions.register(SiteActions.restoreAction());
    actions.register(SiteActions.stageAction());
    actions.register(SiteActions.finaliseAction());
    actions.register(SiteActions.notariseAction());
  }

  static statusAction() {
    return {
      name: "get_status",
      description:
        "Read SwitchProof's current state on this page: the active pack, every pack's progress, the source mapping and destination options, validation counts, named exceptions, staging and finalisation receipts, the optional notarisation, the desk permissions and the links to the two partner sites. It is read-only. Call it first in a migration request, and again before any write or irreversible call that needs the latest version or record keys.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.getStatus,
    };
  }

  static getStatus() {
    return buildStatus();
  }

  static selectPackAction() {
    return {
      name: "select_pack",
      description:
        "Call it only when the visitor asks to switch to a different migration pack. Sets the active pack to support, crm, invoicing, projects or ecommerce, returns its batch, version and next step. It does not read the desks or change saved work in any pack.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["packId"],
        properties: {
          packId: {
            type: "string",
            enum: PACK_ID_LIST as string[],
            description: "Pack id from website_get_status: support, crm, invoicing, projects or ecommerce.",
          },
        },
      },
      execute: SiteActions.selectPack,
    };
  }

  static async selectPack(args: Record<string, unknown>): Promise<OpResult> {
    const result = selectPack(args.packId as PackId);
    if (!result.ok) return result;
    const state = loadState();
    const active = await activeDetails(state, state.activePackId);
    return {
      ...result,
      packId: active.packId,
      packName: active.packName,
      batchId: active.batchId,
      mappingVersion: active.mappingVersion,
      version: state.rev,
      phase: active.phase,
      status: active.status,
      nextStep: active.nextStep,
      consent: {
        sourceSuite: state.consent.source,
        targetSuite: state.consent.target,
      },
    };
  }

  static readDesksAction() {
    return {
      name: "read_desks",
      description:
        "Call it when the visitor asks to read the two demo desks or start the active pack. Reads the synthetic source batch from SourceSuite and the destination import rules from TargetSuite through the read-only desk bridges, then builds the starting mapping on this page. Requires both desk permissions in the Permissions panel; if either is off it refuses and changes nothing. It never writes to either desk.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.readDesks,
    };
  }

  static readDesks() {
    return readDesks();
  }

  static setMappingAction() {
    return {
      name: "set_mapping",
      description:
        "Call it only when the visitor asks or agrees to map a source value to a destination value. Sets and confirms one value in the active pack's mapping, increments the mapping version, clears earlier approval, staging and finalisation state for that plan, and returns fresh validation counts and remaining issues. Use the exact source value and an allowed destination value from website_get_status; ask the visitor before choosing a business meaning. Refuses values that are not in the batch or not allowed by the destination rules.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["value", "targetValue"],
        properties: {
          value: {
            type: "string",
            minLength: 1,
            maxLength: 120,
            description: "Exact source value from website_get_status active.needsMapping, such as Pending - Customer.",
          },
          targetValue: {
            type: "string",
            minLength: 1,
            maxLength: 80,
            description: "Allowed destination value chosen by the visitor; options are listed next to the source value.",
          },
        },
      },
      execute: SiteActions.setMapping,
    };
  }

  static async setMapping(args: Record<string, unknown>): Promise<OpResult> {
    const state = loadState();
    return setMappingConfirmed(state.activePackId, String(args.value ?? ""), String(args.targetValue ?? ""));
  }

  static excludeAction() {
    return {
      name: "exclude_record",
      description:
        "Call it only when the visitor asks to leave a named record out of the migration and gives a reason. Records one exclusion with the visitor's reason, applies the pack's declared cascade to dependent child records, clears earlier approval, staging and finalisation state, and returns fresh validation counts and named exceptions. The record key comes from website_get_status, such as tickets:T-1003. Never invent a reason: ask the visitor.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["key", "reason"],
        properties: {
          key: {
            type: "string",
            minLength: 3,
            maxLength: 160,
            description: "Record key from website_get_status, in collection:id form such as tickets:T-1003.",
          },
          reason: {
            type: "string",
            minLength: 3,
            maxLength: 240,
            description: "Short reason the visitor gave for leaving this record out.",
          },
        },
      },
      execute: SiteActions.exclude,
    };
  }

  static async exclude(args: Record<string, unknown>): Promise<OpResult> {
    const state = loadState();
    const reason = String(args.reason ?? "").trim();
    if (reason.length < 3) {
      return {
        ok: false,
        field: "reason",
        reason: "Give a short reason from the visitor (at least 3 characters) and try again.",
        version: state.rev,
      };
    }
    return excludeRecord(state.activePackId, String(args.key ?? "").trim(), reason);
  }

  static restoreAction() {
    return {
      name: "restore_record",
      description:
        "Call it only when the visitor asks to put an excluded record back into the migration. Removes one explicit exclusion by key, clears earlier approval, staging and finalisation state, and returns fresh validation counts. A record excluded only by a parent's cascade returns when its parent returns.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["key"],
        properties: {
          key: {
            type: "string",
            minLength: 3,
            maxLength: 160,
            description: "Excluded record key from website_get_status active.exclusions, such as tickets:T-1003.",
          },
        },
      },
      execute: SiteActions.restore,
    };
  }

  static restore(args: Record<string, unknown>): Promise<OpResult> {
    return restoreRecord(loadState().activePackId, String(args.key ?? "").trim());
  }

  static stageAction() {
    return {
      name: "stage_import",
      description:
        "Call it only when the visitor asks to stage the validated batch on TargetSuite. First call website_get_status and pass its version as expectedVersion. Checks that validation passed with no open exceptions, the mapping is complete and TargetSuite permission is on; refuses with the blocking reason otherwise. TargetSuite then opens its own window where the visitor confirms before anything is staged. Returns TargetSuite's staging receipt and digest, or the refusal or cancellation. Staging is idempotent for the same mapping version and digest.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["expectedVersion"],
        properties: {
          expectedVersion: {
            type: "integer",
            minimum: 0,
            description: "Latest page version from website_get_status, or from the last change in this turn.",
          },
        },
      },
      execute: SiteActions.stage,
    };
  }

  static stage(args: Record<string, unknown>): Promise<OpResult> {
    return stageImport({ expectedVersion: args.expectedVersion as number, actor: "agent" });
  }

  static finaliseAction() {
    return {
      name: "finalise_import",
      description:
        "Call it only when the visitor asks to finalise the staged migration. First call website_get_status in the same turn and pass its version as expectedVersion. The browser asks the visitor to confirm with the exact counts and digest, then TargetSuite opens its own window and asks again before anything goes live. Refuses a stale expectedVersion or a run that is not validated, currently staged and verified. Returns TargetSuite's finalisation receipt.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["expectedVersion"],
        properties: {
          expectedVersion: {
            type: "integer",
            minimum: 0,
            description: "Latest page version from website_get_status; a stale value is refused before the dialog opens.",
          },
        },
      },
      execute: SiteActions.finalise,
    };
  }

  static finalise(args: Record<string, unknown>): Promise<OpResult> {
    return finaliseImport({ expectedVersion: args.expectedVersion as number, actor: "agent" });
  }

  static notariseAction() {
    return {
      name: "notarise_proof",
      description:
        "Call it only when the visitor asks for a notary attestation on a finalised proof. First call website_get_status in the same turn and pass its version as expectedVersion. The browser asks the visitor to confirm exactly which receipt metadata is sent; SwitchProof then posts only those receipt fields to the optional SwitchProof notary and verifies the ECDSA attestation in this browser. Refuses a stale expectedVersion or a pack that is not finalised with a current verified proof. No record content is sent.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["expectedVersion"],
        properties: {
          expectedVersion: {
            type: "integer",
            minimum: 0,
            description: "Latest page version from website_get_status; a stale value is refused before the dialog opens.",
          },
        },
      },
      execute: SiteActions.notarise,
    };
  }

  static notarise(args: Record<string, unknown>): Promise<OpResult> {
    return notariseProofAction({ expectedVersion: args.expectedVersion });
  }
}

/**
 * Read-only confirmation details for site.js's irreversible dialogs.
 * Returns { refusal } when the site's own check refuses the call, so no dialog opens.
 */
export async function reviewDetailsFor(
  action: string,
  args: Record<string, unknown> = {},
): Promise<{ refusal?: string; details?: Record<string, string> }> {
  const result = await reviewIrreversible(action, args);
  return result.refusal ? { refusal: result.refusal } : { details: result.details ?? {} };
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
