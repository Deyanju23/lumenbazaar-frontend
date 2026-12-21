import type { JsonObject, JsonValue } from "@/services/api/schemas";

export const SCHEMA_VIRTUALIZATION_THRESHOLD = 50;
export const MAX_SCHEMA_DEPTH = 8;

export type SchemaSection = "input" | "output";

export type FlattenedSchemaRow = {
  depth: number;
  key: string;
  path: string;
  pointer: string;
  type: string;
  required?: boolean;
  branch?: string;
  discriminator?: string;
  bounded?: boolean;
};

export type SchemaValidationStatus = {
  inputValid: boolean;
  outputValid: boolean;
  messages: string[];
};

type WalkContext = {
  depth: number;
  inheritedRequired: Set<string>;
  path: string;
  pointer: string;
};

type WalkState = {
  expandedPaths: Set<string>;
  rows: FlattenedSchemaRow[];
  root: JsonObject;
  searchQuery?: string;
  stack: JsonObject[];
};

const COMPOSITION_KEYWORDS = ["allOf", "anyOf", "oneOf"] as const;

export function validateResourceSchemas(
  inputSchema: JsonObject,
  outputSchema: JsonObject
): SchemaValidationStatus {
  const messages: string[] = [];
  const inputValid = isObjectSchema(inputSchema);
  const outputValid = isObjectSchema(outputSchema);

  if (!inputValid) {
    messages.push("Input schema should describe an object.");
  }

  if (!outputValid) {
    messages.push("Output schema should describe an object.");
  }

  return {
    inputValid,
    messages,
    outputValid
  };
}

export function buildExampleFromSchema(schema: JsonObject): JsonObject {
  const merged = mergedExampleSchema(schema, schema, []);
  const properties = merged.properties;

export function generateSchemaExample(schema: JsonObject, depth = 0, seenRefs = new Set<string>): JsonValue {
  if (depth > 5) {
    return null;
  }

  if (!isPlainObject(schema)) {
    return null;
  }

  const ref = schema["$ref"];
  if (typeof ref === "string") {
    if (seenRefs.has(ref)) {
      return null;
    }
    seenRefs.add(ref);
  }

  const examples = schema.examples;
  if (Array.isArray(examples) && examples.length > 0) {
    return (examples[0] ?? null) as JsonValue;
  }

  return Object.fromEntries(
    Object.entries(properties).map(([key, value]) => [key, exampleForProperty(value, schema, [])])
  );
}

export function prettyJson(value: JsonValue) {
  return JSON.stringify(value, null, 2);
}

function exampleForProperty(schema: JsonValue, root: JsonObject, stack: JsonObject[]): JsonValue {
  if (!isPlainObject(schema)) {
    return null;
  }

  if (stack.includes(schema)) {
    return null;
  }

  const resolved = resolveSchema(schema, root);
  if (resolved === null) {
    return null;
  }

  const effective = mergedExampleSchema(resolved, root, stack);
  const examples = effective.examples;

  if (Array.isArray(examples) && examples.length > 0) {
    return (examples[0] ?? null) as JsonValue;
  }

  switch (effective.type) {
    case "array":
      return [];
    case "boolean":
      return true;
    case "integer":
    case "number":
      return 1;
    case "object": {
      const properties = effective.properties;
      if (!isPlainObject(properties)) return {};
      return Object.fromEntries(
        Object.entries(properties).map(([key, value]) => [
          key,
          exampleForProperty(value, root, [...stack, resolved])
        ])
      );
    }
    case "string":
      return "example";
    default:
      return null;
  }
}

function mergedExampleSchema(
  schema: JsonObject,
  root: JsonObject,
  stack: JsonObject[]
): JsonObject {
  const resolved = resolveSchema(schema, root) ?? schema;
  if (stack.includes(resolved)) {
    return resolved;
  }
  const nextStack = [...stack, resolved];
  const allOf = resolved.allOf;

  if (Array.isArray(allOf)) {
    const mergedProperties: Record<string, JsonValue> = {};
    let mergedType = resolved.type;
    for (const branch of allOf) {
      if (!isPlainObject(branch)) continue;
      const branchMerged = mergedExampleSchema(branch, root, nextStack);
      if (isPlainObject(branchMerged.properties)) {
        Object.assign(mergedProperties, branchMerged.properties);
      }
      if (mergedType === undefined && branchMerged.type !== undefined) {
        mergedType = branchMerged.type;
      }
    }
    const ownProperties = isPlainObject(resolved.properties) ? resolved.properties : {};
    Object.assign(mergedProperties, ownProperties);

    if (resolved.type === undefined && Object.keys(mergedProperties).length > 0) {
      mergedType = "object";
    }

    const merged: JsonObject = { ...resolved, properties: mergedProperties };
    if (mergedType !== undefined) merged.type = mergedType;
    return merged;
  }

  if (resolved.type === undefined) {
    for (const keyword of ["oneOf", "anyOf"] as const) {
      const branches = resolved[keyword];
      if (Array.isArray(branches)) {
        const first = branches.find(isPlainObject);
        if (first !== undefined) {
          return mergedExampleSchema(first, root, nextStack);
        }
      }
    }
  }

  return resolved;
}

function isObjectSchema(schema: JsonObject) {
  return schema.type === "object" && isPlainObject(schema.properties);
}

function isPlainObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function encodeJsonPointerToken(token: string) {
  return token.replace(/~/g, "~0").replace(/\//g, "~1");
}

export function decodeJsonPointerToken(token: string): string | null {
  if (/~(?![01])/.test(token)) return null;
  return token.replace(/~1/g, "/").replace(/~0/g, "~");
}

function encodePointerFragment(pointer: string) {
  if (pointer === "") return "";
  const tokens = pointer.split("/").slice(1);
  return `/${tokens
    .map((token) =>
      encodeURIComponent(encodeJsonPointerToken(decodeJsonPointerToken(token) ?? token))
    )
    .join("/")}`;
}

function decodePointerFragment(encoded: string): string | null {
  if (!encoded.startsWith("/")) return null;
  const rawTokens = encoded.slice(1).split("/");
  const tokens: string[] = [];

  for (const raw of rawTokens) {
    let decodedUri: string;
    try {
      decodedUri = decodeURIComponent(raw);
    } catch {
      return null;
    }
    const decoded = decodeJsonPointerToken(decodedUri);
    if (decoded === null) return null;
    tokens.push(decoded);
  }

  return `/${tokens.map(encodeJsonPointerToken).join("/")}`;
}

/**
 * Canonical deep-link fragment for a JSON Pointer inside a schema section.
 * Example: `#schema-input=/properties/city`.
 */
export function schemaFieldFragment(section: SchemaSection, pointer: string) {
  return `#schema-${section}=${encodePointerFragment(pointer)}`;
}

export function parseSchemaFieldFragment(
  hash: string
): { pointer: string; section: SchemaSection } | null {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  const match = /^schema-(input|output)=(.+)$/.exec(raw);
  if (!match) return null;
  const pointer = decodePointerFragment(match[2] ?? "");
  if (pointer === null) return null;
  return { pointer, section: match[1] as SchemaSection };
}

function tokenizePointer(pointer: string): string[] | null {
  if (!pointer.startsWith("/")) return null;
  const tokens: string[] = [];
  for (const raw of pointer.slice(1).split("/")) {
    const decoded = decodeJsonPointerToken(raw);
    if (decoded === null) return null;
    tokens.push(decoded);
  }
  return tokens;
}

/** Derives the same dot/branch path used by the flattened tree from a pointer. */
export function expansionPathFromPointer(pointer: string): string | null {
  const tokens = tokenizePointer(pointer);
  if (tokens === null || tokens.length === 0) return null;
  const segments: string[] = [];
  let index = 0;

  while (index < tokens.length) {
    const token = tokens[index];
    const next = tokens[index + 1];
    if (token === "properties" && next !== undefined) {
      segments.push(next);
      index += 2;
      continue;
    }
    if (
      (COMPOSITION_KEYWORDS as readonly string[]).includes(token ?? "") &&
      next !== undefined &&
      /^\d+$/.test(next)
    ) {
      segments.push(`${token}[${next}]`);
      index += 2;
      continue;
    }
    return null;
  }

  return segments.length === 0 ? null : segments.join(".");
}

export function expansionPathsForPointer(pointer: string): string[] | null {
  const path = expansionPathFromPointer(pointer);
  if (path === null) return null;
  const segments = path.split(".");
  const paths: string[] = [];
  for (let i = 1; i < segments.length; i++) {
    paths.push(segments.slice(0, i).join("."));
  }
  return paths;
}

function resolveSchema(schema: JsonObject, root: JsonObject): JsonObject | null {
  const ref = schema.$ref;
  if (typeof ref !== "string") return schema;
  if (!ref.startsWith("#")) return null;
  const tokens = tokenizePointer(ref.slice(1) === "" ? "/" : ref.slice(1));
  if (tokens === null) return null;
  let current: JsonValue = root;
  for (const token of tokens) {
    if (!isPlainObject(current)) return null;
    const next: JsonValue | undefined = current[token];
    if (next === undefined) return null;
    current = next;
  }
  return isPlainObject(current) ? current : null;
}

/**
 * Validates a schema field deep link and returns the tree paths that must be
 * expanded to reveal it. Returns null for invalid or unmatched fragments.
 */
export function resolveSchemaFieldLink(
  schema: JsonObject,
  pointer: string
): { expansionPaths: string[]; pointer: string } | null {
  const expansionPaths = expansionPathsForPointer(pointer);
  if (expansionPaths === null) return null;
  const tokens = tokenizePointer(pointer);
  if (tokens === null || tokens.length === 0) return null;

  let current: JsonObject | null = schema;
  let index = 0;
  while (index < tokens.length) {
    const token = tokens[index];
    const next = tokens[index + 1];
    if (current === null) return null;
    const resolved = resolveSchema(current, schema);
    if (resolved === null) return null;

    if (token === "properties" && next !== undefined) {
      const properties = resolved.properties;
      if (!isPlainObject(properties)) return null;
      const child = properties[next];
      if (!isPlainObject(child)) return null;
      current = child;
      index += 2;
      continue;
    }

    if (
      (COMPOSITION_KEYWORDS as readonly string[]).includes(token ?? "") &&
      next !== undefined &&
      /^\d+$/.test(next)
    ) {
      const branches = resolved[token!];
      if (!Array.isArray(branches)) return null;
      const branch = branches[Number(next)];
      if (!isPlainObject(branch)) return null;
      current = branch;
      index += 2;
      continue;
    }

    return null;
  }

  return { expansionPaths, pointer };
}

export function flattenSchemaForVirtualization(
  schema: JsonObject,
  expandedPaths: Set<string>,
  searchQuery?: string
): FlattenedSchemaRow[] {
  const state: WalkState = {
    expandedPaths,
    rows: [],
    root: schema,
    searchQuery,
    stack: []
  };

  walkSchema(schema, { depth: 0, inheritedRequired: new Set(), path: "", pointer: "" }, state);
  return state.rows;
}

function shouldExpand(state: WalkState, path: string, node: JsonObject) {
  if (state.expandedPaths.has(path)) return true;
  if (state.searchQuery && state.searchQuery.length > 0) {
    try {
      return JSON.stringify(node).toLowerCase().includes(state.searchQuery.toLowerCase());
    } catch {
      return false;
    }
  }
  return false;
}

function typeOf(node: JsonObject) {
  if (typeof node.type === "string") return node.type;
  if (node.oneOf !== undefined || node.anyOf !== undefined) return "union";
  if (node.allOf !== undefined) return "object";
  return "any";
}

function requiredNames(node: JsonObject): string[] {
  if (!Array.isArray(node.required)) return [];
  return node.required.filter((value): value is string => typeof value === "string");
}

function collectEffectiveRequired(
  node: JsonObject,
  root: JsonObject,
  stack: JsonObject[]
): Set<string> {
  const resolved = resolveSchema(node, root) ?? node;
  if (stack.includes(resolved)) return new Set();
  const nextStack = [...stack, resolved];
  const required = new Set(requiredNames(resolved));
  const allOf = resolved.allOf;

  if (Array.isArray(allOf)) {
    for (const branch of allOf) {
      if (!isPlainObject(branch)) continue;
      for (const name of collectEffectiveRequired(branch, root, nextStack)) {
        required.add(name);
      }
    }
  }

  return required;
}

function discriminatorHint(node: JsonObject, branch: JsonObject): string | undefined {
  const discriminator = node.discriminator;
  if (!isPlainObject(discriminator)) return undefined;
  const propertyName =
    typeof discriminator.propertyName === "string" ? discriminator.propertyName : undefined;
  if (propertyName === undefined) return undefined;

  const branchRef = typeof branch.$ref === "string" ? branch.$ref : undefined;
  const mapping = discriminator.mapping;
  if (branchRef !== undefined && isPlainObject(mapping)) {
    const key = Object.keys(mapping).find((candidate) => mapping[candidate] === branchRef);
    if (key !== undefined) return `${propertyName}: ${key}`;
  }

  const properties = branch.properties;
  if (isPlainObject(properties)) {
    const property = properties[propertyName];
    if (isPlainObject(property)) {
      if (typeof property.const === "string" || typeof property.const === "number") {
        return `${propertyName}: ${String(property.const)}`;
      }
      if (Array.isArray(property.enum) && property.enum.length === 1) {
        return `${propertyName}: ${String(property.enum[0])}`;
      }
    }
  }

  return `${propertyName} (discriminator)`;
}

function walkSchema(node: JsonObject, context: WalkContext, state: WalkState) {
  if (context.depth > MAX_SCHEMA_DEPTH) {
    state.rows.push({
      bounded: true,
      depth: context.depth,
      key: "Bounded recursion limit reached",
      path: `${context.path || "root"}.bounded`,
      pointer: context.pointer,
      type: "truncated"
    });
    return;
  }

  const ref = node.$ref;
  let working = node;

  if (typeof ref === "string") {
    const resolved = resolveSchema(node, state.root);
    if (resolved === null) {
      state.rows.push({
        bounded: true,
        depth: context.depth,
        key: "Unsupported reference",
        path: context.path,
        pointer: context.pointer,
        type: "unsupported"
      });
      return;
    }
    if (state.stack.includes(resolved)) {
      state.rows.push({
        bounded: true,
        depth: context.depth,
        key: "Recursive schema truncated",
        path: context.path,
        pointer: context.pointer,
        type: "truncated"
      });
      return;
    }
    working = resolved;
  }

  if (state.stack.includes(working)) {
    state.rows.push({
      bounded: true,
      depth: context.depth,
      key: "Recursive schema truncated",
      path: context.path,
      pointer: context.pointer,
      type: "truncated"
    });
    return;
  }

  const nextStack = [...state.stack, working];
  const baseRequired = new Set([
    ...context.inheritedRequired,
    ...collectEffectiveRequired(working, state.root, state.stack)
  ]);

  for (const keyword of COMPOSITION_KEYWORDS) {
    const rawBranches = working[keyword];
    if (rawBranches === undefined) continue;

    if (!Array.isArray(rawBranches) || rawBranches.length === 0) {
      state.rows.push({
        bounded: true,
        depth: context.depth,
        key: `${keyword} (unsupported)`,
        path: `${context.path ? `${context.path}.` : ""}${keyword}`,
        pointer: `${context.pointer}/${keyword}`,
        type: "unsupported"
      });
      continue;
    }

    rawBranches.forEach((rawBranch, index) => {
      const branchPointer = `${context.pointer}/${keyword}/${index}`;
      const branchPath = `${context.path ? `${context.path}.` : ""}${keyword}[${index}]`;
      const branch = isPlainObject(rawBranch) ? rawBranch : null;
      state.rows.push({
        branch: keyword,
        depth: context.depth,
        discriminator: branch === null ? undefined : discriminatorHint(working, branch),
        key: `${keyword}[${index}]`,
        path: branchPath,
        pointer: branchPointer,
        type: "composition"
      });

      if (branch === null) {
        state.rows.push({
          bounded: true,
          depth: context.depth + 1,
          key: `${keyword}[${index}] (malformed branch)`,
          path: `${branchPath}.malformed`,
          pointer: `${branchPointer}/malformed`,
          type: "unsupported"
        });
        return;
      }

      const branchRequired =
        keyword === "allOf"
          ? new Set([...baseRequired, ...collectEffectiveRequired(branch, state.root, nextStack)])
          : new Set([
              ...context.inheritedRequired,
              ...collectEffectiveRequired(branch, state.root, nextStack)
            ]);

      walkSchema(
        branch,
        {
          depth: context.depth + 1,
          inheritedRequired: branchRequired,
          path: branchPath,
          pointer: branchPointer
        },
        { ...state, stack: nextStack }
      );
    });
  }

  if (isPlainObject(working.properties)) {
    const effectiveRequired = new Set([
      ...context.inheritedRequired,
      ...collectEffectiveRequired(working, state.root, state.stack)
    ]);

    for (const [key, value] of Object.entries(working.properties)) {
      const child = isPlainObject(value) ? value : null;
      const pointer = `${context.pointer}/properties/${encodeJsonPointerToken(key)}`;
      const path = context.path ? `${context.path}.${key}` : key;
      const row: FlattenedSchemaRow = {
        depth: context.depth,
        key,
        path,
        pointer,
        type: child === null ? "any" : typeOf(child)
      };
      if (effectiveRequired.has(key)) row.required = true;
      state.rows.push(row);

      if (
        child !== null &&
        (child.properties !== undefined ||
          child.allOf !== undefined ||
          child.oneOf !== undefined ||
          child.anyOf !== undefined ||
          child.$ref !== undefined) &&
        shouldExpand(state, path, child)
      ) {
        walkSchema(
          child,
          {
            depth: context.depth + 1,
            inheritedRequired: new Set(),
            path,
            pointer
          },
          { ...state, stack: nextStack }
        );
      }
    }
  }
}
