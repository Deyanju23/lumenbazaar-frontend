import { describe, expect, it } from "vitest";

import type { CapabilityDocument } from "@/services/api/schemas";

import {
  buildSchemaFields,
  clearMcpInvocationHistory,
  findMcpTool,
  generateSchemaExample,
  loadMcpInvocationHistory,
  loadMcpToolCatalog,
  MCP_INVOCATION_HISTORY_KEY,
  MCP_INVOCATION_HISTORY_LIMIT,
  mcpToolContracts,
  recordMcpInvocationHistory,
  reopenMcpInvocationHistoryEntry,
  searchSchemaFields,
  toolBudgetCeiling
} from "./mcp-tools";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    removeItem: (key: string) => {
      values.delete(key);
    },
    setItem: (key: string, value: string) => {
      values.set(key, value);
    }
  };
}

describe("MCP tool contracts", () => {
  it("defines the expected paid-resource tools", () => {
    expect(mcpToolContracts.map((tool) => tool.name)).toEqual([
      "search_paid_resources",
      "inspect_resource",
      "call_paid_resource"
    ]);
  });

  it("keeps deterministic error examples attached to every tool", () => {
    expect(mcpToolContracts.every((tool) => tool.deterministicErrors.length > 0)).toBe(true);
    expect(
      findMcpTool("call_paid_resource")?.deterministicErrors.map((error) => error.code)
    ).toContain("SETTLEMENT_FAILED");
  });

  it("calculates the default budget ceiling", () => {
    expect(toolBudgetCeiling()).toBe(1.5);
  });

  it("uses live capability metadata instead of fixtures outside demo mode", async () => {
    const capabilities: CapabilityDocument = {
      catalog: [],
      checkedAt: "2026-12-20T00:00:00.000Z",
      mcp: [
        { enabled: true, name: "inspect_resource", version: "1.0.0" },
        { enabled: true, name: "live_only_tool", version: "2.0.0" },
        { enabled: false, name: "search_paid_resources" }
      ],
      operator: [],
      payment: []
    };
    const catalog = await loadMcpToolCatalog(
      { getCapabilities: async () => capabilities },
      "testnet"
    );

    expect(catalog.source).toBe("api");
    expect(catalog.tools.map((tool) => tool.name)).toEqual(["inspect_resource", "live_only_tool"]);
    expect(catalog.tools[1]?.description).toContain("v2.0.0");
  });

  it("fails closed when live capability metadata is unavailable", async () => {
    const catalog = await loadMcpToolCatalog(
      { getCapabilities: async () => Promise.reject(new Error("offline")) },
      "testnet"
    );

    expect(catalog.source).toBe("unavailable");
    expect(catalog.tools).toEqual([]);
  });
});

describe("MCP schema explorer helpers", () => {
  it("renders nested schema fields and preserves search context", () => {
    const fields = buildSchemaFields(
      {
        $defs: {
          payment: {
            properties: {
              signature: { description: "Signed authorization", type: "string" }
            },
            type: "object"
          }
        },
        properties: {
          arguments: {
            properties: {
              query: { type: "string" }
            },
            required: ["query"],
            type: "object"
          },
          payment: { $ref: "#/$defs/payment" }
        },
        type: "object"
      },
      "input"
    );

    expect(fields.map((field) => field.path)).toContain("input.arguments");
    const nested = fields.find((field) => field.name === "arguments")?.children[0];
    expect(nested?.path).toBe("input.arguments.query");
    expect(nested?.required).toBe(true);

    const matches = searchSchemaFields(fields, "signature");
    expect(matches[0]?.field.path).toBe("input.payment.signature");
    expect(matches[0]?.context).toContain("payment");
  });

  it("fails safely on recursive and unsupported schema constructs", () => {
    const fields = buildSchemaFields({
      $defs: {
        node: {
          properties: {
            next: { $ref: "#/$defs/node" }
          },
          type: "object"
        }
      },
      anyOf: [{ type: "string" }, { type: "number" }],
      properties: {
        node: { $ref: "#/$defs/node" },
        missing: { $ref: "#/$defs/missing" }
      },
      type: "object"
    });

    const unsupported = fields.find((field) => field.name === "anyOf");
    expect(unsupported?.unsupported).toBe(true);
    expect(fields.every((field) => Array.isArray(field.children))).toBe(true);
    expect(JSON.stringify(fields)).toContain("Unresolved reference");
    expect(JSON.stringify(fields)).toContain("Recursive reference stopped");
  });

  it("generates a local example without invoking a tool", () => {
    expect(
      generateSchemaExample({
        properties: {
          limit: { minimum: 1, type: "integer" },
          network: { enum: ["stellar:testnet"], type: "string" },
          nested: {
            properties: { flag: { type: "boolean" } },
            type: "object"
          }
        },
        required: ["limit"],
        type: "object"
      })
    ).toEqual({
      limit: 1,
      network: "stellar:testnet",
      nested: { flag: false }
    });
  });
});

describe("MCP invocation history privacy and retention", () => {
  it("redacts credentials and payment payloads before persistence", () => {
    const storage = memoryStorage();
    recordMcpInvocationHistory(
      {
        durationMs: 12,
        outcome: "success",
        request: {
          headers: { Authorization: "Bearer secret-token" },
          input: {
            nested: {
              paymentPayload: { signature: "signed-value" },
              q: "weather"
            }
          },
          sessionToken: "token-123"
        },
        toolName: "search_paid_resources"
      },
      storage
    );

    const raw = storage.getItem(MCP_INVOCATION_HISTORY_KEY) ?? "";
    expect(raw).not.toContain("secret-token");
    expect(raw).not.toContain("signed-value");
    expect(raw).not.toContain("token-123");
    expect(raw).toContain("[redacted]");
    expect(raw).toContain("weather");

    const loaded = loadMcpInvocationHistory(storage);
    expect(loaded[0]?.toolName).toBe("search_paid_resources");
    expect(loaded[0]?.durationMs).toBe(12);
    expect(loaded[0]?.outcome).toBe("success");
  });

  it("bounds retention, clears all entries, and reopens safely", () => {
    const storage = memoryStorage();
    for (let index = 0; index < MCP_INVOCATION_HISTORY_LIMIT + 5; index += 1) {
      recordMcpInvocationHistory(
        {
          durationMs: index,
          id: `entry_${index}`,
          outcome: "error",
          request: { token: `secret-${index}` },
          toolName: "inspect_resource"
        },
        storage
      );
    }

    const loaded = loadMcpInvocationHistory(storage);
    expect(loaded).toHaveLength(MCP_INVOCATION_HISTORY_LIMIT);
    expect(loaded[0]?.id).toBe(`entry_${MCP_INVOCATION_HISTORY_LIMIT + 4}`);

    const reopened = reopenMcpInvocationHistoryEntry(loaded[0]!);
    expect(reopened.request).toEqual({ token: "[redacted]" });
    expect(loaded[0]?.toolName).toBe("inspect_resource");

    clearMcpInvocationHistory(storage);
    expect(storage.getItem(MCP_INVOCATION_HISTORY_KEY)).toBeNull();
    expect(loadMcpInvocationHistory(storage)).toEqual([]);
  });
});
