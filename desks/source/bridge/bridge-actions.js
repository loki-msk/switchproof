// Actions SourceSuite (demo source platform) shares with other agent sites.
//
// The bridge loads this module in a hidden frame on SourceSuite's own origin. The desk is
// read-only: it describes its synthetic batches and exports one batch. It has no write
// action and never receives SwitchProof visitor data.

import { BATCH_IDS, exportBatch, listBatches } from "../shared/source-data.js";

class BridgeActions {
  // Exact origins allowed to call these actions. SwitchProof's production origin first,
  // then local development origins used by the console.
  static CALLERS = [
    "https://loki-msk.github.io",
    "http://127.0.0.1:5173",
    "http://localhost:5173",
    "http://127.0.0.1:4173",
    "http://localhost:4173",
    "http://127.0.0.1:8080",
    "http://localhost:8080",
  ];

  static registerActions(actions) {
    actions.register(BridgeActions.describeSourceAction());
    actions.register(BridgeActions.exportBatchAction());
  }

  static describeSourceAction() {
    return {
      name: "describe_source",
      description:
        "Read the SourceSuite demo source: the five synthetic batches it can export, their collections and record counts, and its read-only capability. Changes nothing. Call it before exporting a batch.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.CALLERS,
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: BridgeActions.describeSource,
    };
  }

  static exportBatchAction() {
    return {
      name: "export_batch",
      description:
        "Export one synthetic SourceSuite batch by batch id (for example SUP-001 for the support pack or CRM-001 for the CRM pack). Read-only. Returns the batch's source collections and counts. Call describe_source first to learn the batch ids.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.CALLERS,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["batchId"],
        properties: {
          batchId: {
            type: "string",
            enum: BATCH_IDS,
            description: "Batch id from describe_source, such as SUP-001.",
          },
        },
      },
      execute: BridgeActions.exportBatch,
    };
  }

  static describeSource() {
    return {
      ok: true,
      source: {
        name: "SourceSuite (demo platform)",
        schemaVersion: "sourcesuite-synthetic/1",
        note: "Fictional read-only source platform. Every record is synthetic.",
      },
      batches: listBatches(),
      batchIds: BATCH_IDS,
      capabilities: {
        readOnly: true,
        exportBatch: true,
        writes: false,
      },
      notes: [
        "Each batch belongs to one SwitchProof domain pack.",
        "Records are synthetic and designed with a few deliberate defects for the migration demo.",
        "SourceSuite is read-only: it cannot import, edit or delete anything.",
      ],
    };
  }

  static async exportBatch(args) {
    const batch = await exportBatch(args.batchId);
    return { ok: true, ...batch };
  }
}

export const registerActions = BridgeActions.registerActions;
