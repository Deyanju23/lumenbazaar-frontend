import { isDemoMode, type RuntimeEnvironment } from "@/config/runtime";
import { apiClient } from "@/services/api/client";
import type { CapabilityDocument, JsonObject, JsonValue } from "@/services/api/schemas";
import { currentRuntimeMode } from "@/services/runtime-mode";
import { redactSensitivePaymentData } from "@/services/ui-state";

export type McpToolName = "search_paid_resources" | "inspect_resource" | "call_paid_resource";

export type McpToolContract = {
  budget: {
    defaultMaxAmount: string;
    maxCalls: number;
    settlementMode: "exact";
  };
  description: string;
  deterministicErrors: Array<{
    code: string;
    message: string;
  }>;
  inputSchema: JsonObject;
  name: McpToolName;
  outputSchema: JsonObject;
};

export const mcpServerMetadata = {
  name: "lumenbazaar-mcp",
  protocol: "Model Context Protocol",
  resourceDiscovery: "Bazaar off-chain index",
  settlementAdapter: "@x402/stellar",
  version: "0.1.0"
};

export const mcpToolContracts: McpToolContract[] = [
  {
    budget: {
      defaultMaxAmount: "1.0000000",
      maxCalls: 10,
      settlementMode: "exact"
    },
    description: "Search indexed paid HTTP APIs and MCP tools with Bazaar metadata filters.",
    deterministicErrors: [
      {
        code: "RATE_LIMITED",
        message: "Budget exhausted before discovery completed."
      },
      {
        code: "VALIDATION_FAILED",
        message: "Search query or filter shape is invalid."
      }
    ],
    inputSchema: {
      properties: {
        asset: { type: "string" },
        limit: { maximum: 25, minimum: 1, type: "integer" },
        network: { enum: ["stellar:testnet", "stellar:pubnet"], type: "string" },
        q: { type: "string" },
        type: { enum: ["http", "mcp"], type: "string" }
      },
      required: ["q"],
      type: "object"
    },
    name: "search_paid_resources",
    outputSchema: {
      properties: {
        resources: { type: "array" },
        nextCursor: { type: ["string", "null"] }
      },
      required: ["resources", "nextCursor"],
      type: "object"
    }
  },
  {
    budget: {
      defaultMaxAmount: "0.0000000",
      maxCalls: 20,
      settlementMode: "exact"
    },
    description: "Inspect a paid resource, including schemas and x402 payment requirements.",
    deterministicErrors: [
      {
        code: "RESOURCE_NOT_FOUND",
        message: "The resource ID is not indexed."
      },
      {
        code: "SELLER_DOMAIN_UNVERIFIED",
        message: "The seller domain cannot be trusted for paid execution."
      }
    ],
    inputSchema: {
      properties: {
        resourceId: { type: "string" }
      },
      required: ["resourceId"],
      type: "object"
    },
    name: "inspect_resource",
    outputSchema: {
      properties: {
        paymentRequirements: { type: "object" },
        resource: { type: "object" }
      },
      required: ["resource", "paymentRequirements"],
      type: "object"
    }
  },
  {
    budget: {
      defaultMaxAmount: "0.5000000",
      maxCalls: 3,
      settlementMode: "exact"
    },
    description: "Call a paid resource after exact x402 verification and settlement.",
    deterministicErrors: [
      {
        code: "PAYMENT_REQUIRED",
        message: "The tool call requires an x402 authorization payload."
      },
      {
        code: "SETTLEMENT_FAILED",
        message: "The Stellar payment could not be settled."
      },
      {
        code: "REPLAY_DETECTED",
        message: "The authorization payload has already been consumed."
      }
    ],
    inputSchema: {
      properties: {
        arguments: { type: "object" },
        maxAmount: { type: "string" },
        paymentPayload: { type: "object" },
        resourceId: { type: "string" }
      },
      required: ["resourceId", "arguments", "paymentPayload"],
      type: "object"
    },
    name: "call_paid_resource",
    outputSchema: {
      properties: {
        receipt: { type: "object" },
        result: { type: "object" },
        settlement: { type: "object" }
      },
      required: ["result", "settlement", "receipt"],
      type: "object"
    }
  }
];

export function findMcpTool(name: McpToolName) {
  return mcpToolContracts.find((tool) => tool.name === name);
}

export function toolBudgetCeiling() {
  return mcpToolContracts.reduce((sum, tool) => sum + Number(tool.budget.defaultMaxAmount), 0);
}

export type McpToolCatalog = {
  error?: string;
  observedAt: string;
  source: "api" | "demo" | "unavailable";
  tools: McpToolContract[];
};

type McpCapabilityClient = {
  getCapabilities?: () => Promise<CapabilityDocument>;
};

/**
 * Loads tool metadata from the live capability response. Demo mode uses the
 * bundled adapter contracts. Live modes fail closed instead of silently
 * displaying fixture schemas.
 */
export async function loadMcpToolCatalog(
  client: McpCapabilityClient = apiClient,
  mode: RuntimeEnvironment = currentRuntimeMode()
): Promise<McpToolCatalog> {
  const observedAt = new Date().toISOString();

  if (isDemoMode(mode)) {
    return { observedAt, source: "demo", tools: mcpToolContracts };
  }

  if (typeof client.getCapabilities !== "function") {
    return {
      error: "Live MCP capability metadata is unavailable.",
      observedAt,
      source: "unavailable",
      tools: []
    };
  }

  try {
    const capabilities = await client.getCapabilities();
    const tools: McpToolContract[] = [];

    for (const capability of capabilities.mcp) {
      if (!capability.enabled) continue;

      const contract = mcpToolContracts.find((tool) => tool.name === capability.name);
      if (contract !== undefined) {
        tools.push(contract);
        continue;
      }

      tools.push({
        budget: { defaultMaxAmount: "0.0000000", maxCalls: 0, settlementMode: "exact" },
        description: `Live MCP capability${capability.version ? ` v${capability.version}` : ""}.`,
        deterministicErrors: [],
        inputSchema: { properties: {}, type: "object" },
        name: capability.name as McpToolName,
        outputSchema: { properties: {}, type: "object" }
      });
    }

    return { observedAt, source: "api", tools };
  } catch (error) {
    return {
      error:
        error instanceof Error ? error.message : "Live MCP capability metadata is unavailable.",
      observedAt,
      source: "unavailable",
      tools: []
    };
  }
}

export type McpSchemaField = {
  children: McpSchemaField[];
  description?: string;
  enumValues?: string[];
  name: string;
  note?: string;
  path: string;
  required: boolean;
  type: string;
  unsupported: boolean;
};

const MAX_SCHEMA_DEPTH = 8;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Flattens a JSON Schema object into a safe tree. Cycles, unresolved refs, and
 * unsupported composition keywords become explicit non-interactive notes.
 */
export function buildSchemaFields(schema: JsonObject, rootName = "root"): McpSchemaField[] {
  const root = schema;

  function resolveRef(node: JsonObject): {
    node: JsonObject;
    note?: string;
    unsupported?: boolean;
  } {
    if (typeof node.$ref !== "string") return { node };

    const ref = node.$ref;
    const prefix = ref.startsWith("#/$defs/")
      ? "#/$defs/"
      : ref.startsWith("#/definitions/")
        ? "#/definitions/"
        : null;
    if (prefix === null) {
      return { node: {}, note: `Unresolved reference ${ref}.`, unsupported: true };
    }

    const containerKey = prefix === "#/$defs/" ? "$defs" : "definitions";
    const container = root[containerKey];
    let target: unknown = container;

    for (const segment of ref.slice(prefix.length).split("/")) {
      const key = segment.replace(/~1/g, "/").replace(/~0/g, "~");
      if (!isObject(target) || !(key in target)) {
        return { node: {}, note: `Unresolved reference ${ref}.`, unsupported: true };
      }
      target = target[key];
    }

    return isObject(target)
      ? { node: target }
      : { node: {}, note: `Reference ${ref} is not an object schema.`, unsupported: true };
  }

  function walkChildren(
    node: JsonObject,
    path: string,
    depth: number,
    ancestors: Set<string>
  ): McpSchemaField[] {
    if (depth >= MAX_SCHEMA_DEPTH) {
      return [
        {
          children: [],
          name: "…",
          note: "Schema nesting limit reached.",
          path,
          required: false,
          type: "truncated",
          unsupported: true
        }
      ];
    }

    const resolved = resolveRef(node);
    const current = resolved.node;
    const children: McpSchemaField[] = [];
    const required = new Set(
      Array.isArray(current.required)
        ? current.required.filter((entry): entry is string => typeof entry === "string")
        : []
    );

    if (typeof current.type === "string" && ["object", "array"].includes(current.type)) {
      // Continue traversal below.
    }

    for (const keyword of ["oneOf", "anyOf", "allOf"]) {
      if (Array.isArray(current[keyword])) {
        children.push({
          children: [],
          name: keyword,
          note: `Unsupported JSON Schema construct: ${keyword}.`,
          path: `${path}.${keyword}`,
          required: false,
          type: keyword,
          unsupported: true
        });
      }
    }

    if (isObject(current.properties)) {
      for (const [name, value] of Object.entries(current.properties)) {
        const childPath = `${path}.${name}`;
        const childNode = isObject(value) ? value : {};
        const childResolved = resolveRef(childNode);
        const ref = typeof childNode.$ref === "string" ? childNode.$ref : undefined;
        const cyclic = ref !== undefined && ancestors.has(ref);
        const nextAncestors = new Set(ancestors);
        if (ref !== undefined) nextAncestors.add(ref);

        children.push({
          children: cyclic
            ? []
            : walkChildren(childResolved.node, childPath, depth + 1, nextAncestors),
          description:
            typeof childResolved.node.description === "string"
              ? childResolved.node.description
              : undefined,
          enumValues: Array.isArray(childResolved.node.enum)
            ? childResolved.node.enum.map((entry) => String(entry))
            : undefined,
          name,
          note: cyclic ? "Recursive reference stopped." : (childResolved.note ?? resolved.note),
          path: childPath,
          required: required.has(name),
          type: schemaType(childResolved.node),
          unsupported: cyclic || childResolved.unsupported === true || resolved.unsupported === true
        });
      }
    }

    if (current.items !== undefined) {
      const itemNodes = Array.isArray(current.items) ? current.items : [current.items];
      itemNodes.forEach((item, index) => {
        const childNode = isObject(item) ? item : {};
        const childResolved = resolveRef(childNode);
        const itemPath = Array.isArray(current.items) ? `${path}[${index}]` : `${path}[]`;
        children.push({
          children: walkChildren(childResolved.node, itemPath, depth + 1, ancestors),
          description:
            typeof childResolved.node.description === "string"
              ? childResolved.node.description
              : undefined,
          name: Array.isArray(current.items) ? `[${index}]` : "[]",
          note: childResolved.note ?? resolved.note,
          path: itemPath,
          required: false,
          type: schemaType(childResolved.node),
          unsupported: childResolved.unsupported === true || resolved.unsupported === true
        });
      });
    }

    if (isObject(current.additionalProperties)) {
      const childResolved = resolveRef(current.additionalProperties);
      const childPath = `${path}.*`;
      children.push({
        children: walkChildren(childResolved.node, childPath, depth + 1, ancestors),
        name: "*",
        note: childResolved.note ?? resolved.note,
        path: childPath,
        required: false,
        type: schemaType(childResolved.node),
        unsupported: childResolved.unsupported === true || resolved.unsupported === true
      });
    }

    return children;
  }

  return walkChildren(schema, rootName, 0, new Set());
}

function schemaType(node: JsonObject): string {
  if (Array.isArray(node.type)) return node.type.map((entry) => String(entry)).join(" | ");
  if (typeof node.type === "string") return node.type;
  if (Array.isArray(node.enum)) return "enum";
  if (isObject(node.properties)) return "object";
  if (node.items !== undefined) return "array";
  return "unknown";
}

export type McpSchemaSearchMatch = {
  context: string[];
  field: McpSchemaField;
};

/** Searches names, paths, types, and descriptions while keeping parent context. */
export function searchSchemaFields(
  fields: McpSchemaField[],
  query: string
): McpSchemaSearchMatch[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") return [];

  const matches: McpSchemaSearchMatch[] = [];

  function visit(entries: McpSchemaField[], ancestors: string[]) {
    for (const field of entries) {
      const haystack = [
        field.name,
        field.path,
        field.type,
        field.description ?? "",
        ...(field.enumValues ?? [])
      ]
        .join(" ")
        .toLowerCase();

      if (haystack.includes(needle)) {
        matches.push({ context: ancestors, field });
      }
      visit(field.children, [...ancestors, field.name]);
    }
  }

  visit(fields, []);
  return matches;
}

/** Produces a deterministic local example without executing any tool. */
export function generateSchemaExample(
  schema: JsonObject,
  depth = 0,
  root: JsonObject = schema,
  seenRefs: Set<string> = new Set()
): JsonValue {
  if (depth > 6 || !isObject(schema)) return null;

  if (typeof schema.$ref === "string") {
    if (seenRefs.has(schema.$ref)) return null;
    const resolved = resolveLocalSchemaRef(root, schema.$ref);
    if (resolved === null) return null;
    const nextSeen = new Set(seenRefs);
    nextSeen.add(schema.$ref);
    return generateSchemaExample(resolved, depth + 1, root, nextSeen);
  }

  if (Array.isArray(schema.examples) && schema.examples.length > 0) return schema.examples[0]!;
  if (schema.default !== undefined) return schema.default;
  if (Array.isArray(schema.enum) && schema.enum.length > 0) return schema.enum[0]!;

  for (const keyword of ["oneOf", "anyOf", "allOf"]) {
    const variants = schema[keyword];
    if (Array.isArray(variants) && variants.length > 0) {
      const first = variants[0];
      if (isObject(first)) return generateSchemaExample(first, depth + 1, root, seenRefs);
    }
  }

  const type = Array.isArray(schema.type)
    ? (schema.type.find((entry) => entry !== "null") ?? schema.type[0])
    : schema.type;

  if (type === "object" || isObject(schema.properties)) {
    const result: JsonObject = {};
    if (isObject(schema.properties)) {
      for (const [key, value] of Object.entries(schema.properties)) {
        result[key] = isObject(value)
          ? generateSchemaExample(value, depth + 1, root, seenRefs)
          : "string";
      }
    }
    return result;
  }

  if (type === "array") {
    const item = Array.isArray(schema.items) ? schema.items[0] : schema.items;
    return [isObject(item) ? generateSchemaExample(item, depth + 1, root, seenRefs) : "string"];
  }

  if (type === "integer" || type === "number") {
    return typeof schema.minimum === "number" ? schema.minimum : 0;
  }

  if (type === "boolean") return false;
  if (type === "null") return null;
  if (typeof schema.format === "string" && schema.format === "date-time") {
    return "2026-01-01T00:00:00.000Z";
  }

  return "string";
}

function resolveLocalSchemaRef(root: JsonObject, ref: string): JsonObject | null {
  const prefix = ref.startsWith("#/$defs/")
    ? "#/$defs/"
    : ref.startsWith("#/definitions/")
      ? "#/definitions/"
      : null;
  if (prefix === null) return null;

  const containerKey = prefix === "#/$defs/" ? "$defs" : "definitions";
  let target: unknown = root[containerKey];
  for (const segment of ref.slice(prefix.length).split("/")) {
    const key = segment.replace(/~1/g, "/").replace(/~0/g, "~");
    if (!isObject(target) || !(key in target)) return null;
    target = target[key];
  }

  return isObject(target) ? target : null;
}

export const MCP_INVOCATION_HISTORY_KEY = "lumenbazaar.mcp.invocation-history.v1";
export const MCP_INVOCATION_HISTORY_LIMIT = 20;

export type McpInvocationOutcome = "success" | "error" | "preview";

export type McpInvocationHistoryEntry = {
  durationMs: number;
  error: string | null;
  id: string;
  outcome: McpInvocationOutcome;
  request: unknown;
  startedAt: string;
  toolName: string;
};

type StorageLike = Pick<Storage, "getItem" | "removeItem" | "setItem">;

function browserStorage(): StorageLike | undefined {
  if (typeof window === "undefined") return undefined;
  return window.localStorage;
}

export function redactMcpHistoryPayload(value: unknown): unknown {
  return redactSensitivePaymentData(value);
}

function sanitizeEntry(entry: McpInvocationHistoryEntry): McpInvocationHistoryEntry {
  return {
    ...entry,
    durationMs: Number.isFinite(entry.durationMs) && entry.durationMs >= 0 ? entry.durationMs : 0,
    request: redactMcpHistoryPayload(entry.request)
  };
}

export function loadMcpInvocationHistory(
  storage: StorageLike | undefined = browserStorage()
): McpInvocationHistoryEntry[] {
  if (storage === undefined) return [];
  const raw = storage.getItem(MCP_INVOCATION_HISTORY_KEY);
  if (raw === null) return [];

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      storage.removeItem(MCP_INVOCATION_HISTORY_KEY);
      return [];
    }

    return parsed
      .filter((entry): entry is McpInvocationHistoryEntry => {
        if (!isObject(entry)) return false;
        return (
          typeof entry.id === "string" &&
          typeof entry.toolName === "string" &&
          typeof entry.startedAt === "string" &&
          typeof entry.durationMs === "number" &&
          typeof entry.outcome === "string" &&
          ["success", "error", "preview"].includes(entry.outcome)
        );
      })
      .slice(0, MCP_INVOCATION_HISTORY_LIMIT)
      .map((entry) =>
        sanitizeEntry({
          ...entry,
          error: typeof entry.error === "string" ? entry.error : null
        })
      );
  } catch {
    storage.removeItem(MCP_INVOCATION_HISTORY_KEY);
    return [];
  }
}

export function recordMcpInvocationHistory(
  input: {
    durationMs: number;
    error?: string | null;
    id?: string;
    outcome: McpInvocationOutcome;
    request: unknown;
    startedAt?: string;
    toolName: string;
  },
  storage: StorageLike | undefined = browserStorage()
): McpInvocationHistoryEntry {
  const entry = sanitizeEntry({
    durationMs: input.durationMs,
    error: input.error ?? null,
    id: input.id ?? `mcp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    outcome: input.outcome,
    request: input.request,
    startedAt: input.startedAt ?? new Date().toISOString(),
    toolName: input.toolName
  });

  if (storage === undefined) return entry;

  const next = [entry, ...loadMcpInvocationHistory(storage)].slice(0, MCP_INVOCATION_HISTORY_LIMIT);
  storage.setItem(MCP_INVOCATION_HISTORY_KEY, JSON.stringify(next));

  return entry;
}

export function clearMcpInvocationHistory(storage: StorageLike | undefined = browserStorage()) {
  storage?.removeItem(MCP_INVOCATION_HISTORY_KEY);
}

/** Returns a redacted preview copy; reopening never invokes a tool. */
export function reopenMcpInvocationHistoryEntry(
  entry: McpInvocationHistoryEntry
): McpInvocationHistoryEntry {
  return sanitizeEntry(entry);
}
