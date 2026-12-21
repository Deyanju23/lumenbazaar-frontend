"use client";

import {
  Bot,
  CircleDollarSign,
  Eye,
  FileJson,
  History,
  Search,
  Sparkles,
  Trash2
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/surfaces";
import { isDemoMode, loadRuntimeConfig } from "@/config/runtime";
import {
  buildSchemaFields,
  clearMcpInvocationHistory,
  findMcpTool,
  generateSchemaExample,
  loadMcpInvocationHistory,
  loadMcpToolCatalog,
  mcpServerMetadata,
  mcpToolContracts,
  recordMcpInvocationHistory,
  reopenMcpInvocationHistoryEntry,
  searchSchemaFields,
  type McpInvocationHistoryEntry,
  type McpSchemaField,
  type McpToolCatalog,
  type McpToolContract,
  type McpToolName
} from "@/services/mcp-tools";
import type { JsonObject } from "@/services/api/schemas";

export function McpToolInspector() {
  const config = loadRuntimeConfig();
  const mode = config.environment;
  const [catalog, setCatalog] = useState<McpToolCatalog | null>(() =>
    isDemoMode(mode)
      ? { observedAt: new Date().toISOString(), source: "demo", tools: mcpToolContracts }
      : null
  );
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [selectedTool, setSelectedTool] = useState<McpToolName>("search_paid_resources");
  const [maxAmount, setMaxAmount] = useState("1.0000000");
  const [maxCalls, setMaxCalls] = useState(10);
  const [searchQuery, setSearchQuery] = useState("");
  const [example, setExample] = useState<string>("");
  const [history, setHistory] = useState<McpInvocationHistoryEntry[]>(() =>
    typeof window === "undefined" ? [] : loadMcpInvocationHistory()
  );
  const [reopenedPreview, setReopenedPreview] = useState<McpInvocationHistoryEntry | null>(null);
  const [historyNotice, setHistoryNotice] = useState<string>("");

  useEffect(() => {
    if (catalog !== null) return;
    let active = true;
    loadMcpToolCatalog()
      .then((loaded) => {
        if (!active) return;
        setCatalog(loaded);
        setCatalogError(loaded.error ?? null);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setCatalogError(error instanceof Error ? error.message : "MCP metadata is unavailable.");
      });
    return () => {
      active = false;
    };
  }, [catalog]);

  const tools = useMemo(() => catalog?.tools ?? [], [catalog]);
  const tool = useMemo(
    () => tools.find((entry) => entry.name === selectedTool) ?? tools[0],
    [selectedTool, tools]
  );

  const inputFields = useMemo(
    () => (tool === undefined ? [] : buildSchemaFields(tool.inputSchema, "input")),
    [tool]
  );
  const outputFields = useMemo(
    () => (tool === undefined ? [] : buildSchemaFields(tool.outputSchema, "output")),
    [tool]
  );
  const inputMatches = useMemo(
    () => searchSchemaFields(inputFields, searchQuery),
    [inputFields, searchQuery]
  );
  const outputMatches = useMemo(
    () => searchSchemaFields(outputFields, searchQuery),
    [outputFields, searchQuery]
  );
  const matchingTools = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    if (needle === "") return [];
    return tools.filter((entry) => entry.name.toLowerCase().includes(needle));
  }, [searchQuery, tools]);

  function selectTool(contract: McpToolContract) {
    setSelectedTool(contract.name);
    setMaxAmount(contract.budget.defaultMaxAmount);
    setMaxCalls(contract.budget.maxCalls);
    setExample("");
  }

  function generateExample() {
    if (tool === undefined) return;
    const value = generateSchemaExample(tool.inputSchema);
    setExample(JSON.stringify(value, null, 2));
    setHistoryNotice("");
  }

  function recordPreview() {
    if (tool === undefined) return;
    const request =
      example.trim() === "" ? generateSchemaExample(tool.inputSchema) : safeParse(example);
    recordMcpInvocationHistory({
      durationMs: 0,
      outcome: "preview",
      request: { input: request, tool: tool.name },
      toolName: tool.name
    });
    setHistory(loadMcpInvocationHistory());
    setHistoryNotice("Saved a redacted local preview in history.");
  }

  function clearHistory() {
    clearMcpInvocationHistory();
    setHistory([]);
    setReopenedPreview(null);
    setHistoryNotice("Invocation history cleared.");
  }

  function reopenEntry(entry: McpInvocationHistoryEntry) {
    const preview = reopenMcpInvocationHistoryEntry(entry);
    setReopenedPreview(preview);
    const contract = tools.find((candidate) => candidate.name === preview.toolName);
    if (contract !== undefined) setSelectedTool(contract.name);
    setHistoryNotice("Reopened a read-only preview. No tool was invoked.");
  }

  if (!config.features.enableMcpInspector) {
    return (
      <EmptyState
        title="MCP inspector is disabled"
        description="Enable NEXT_PUBLIC_ENABLE_MCP_INSPECTOR=true to expose local paid-tool contracts."
      />
    );
  }

  if (catalog === null) {
    return <EmptyState title="MCP metadata loading" description="Loading tool schemas." />;
  }

  if (tool === undefined) {
    return (
      <EmptyState
        title="MCP tools are unavailable"
        description={
          catalogError ??
          "No live MCP capability metadata was returned. The explorer does not fall back to fixtures outside demo mode."
        }
      />
    );
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-950">
            <Bot aria-hidden="true" className="h-5 w-5 text-teal-700" />
            MCP tool inspector
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Explore schemas and reopen redacted local request previews. Browsing never invokes a
            tool.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge tone={catalog.source === "api" ? "success" : "info"}>
            {catalog.source === "api" ? "Live capability metadata" : "Explicit demo metadata"}
          </Badge>
          <Badge tone="neutral">{mcpServerMetadata.version}</Badge>
        </div>
      </CardHeader>
      <CardBody className="space-y-6">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <Metadata label="Server" value={mcpServerMetadata.name} />
          <Metadata label="Protocol" value={mcpServerMetadata.protocol} />
          <Metadata label="Discovery" value={mcpServerMetadata.resourceDiscovery} />
          <Metadata label="Settlement" value={mcpServerMetadata.settlementAdapter} />
        </div>

        <section aria-labelledby="mcp-schema-explorer-heading" className="space-y-4">
          <div>
            <h3
              className="flex items-center gap-2 font-semibold text-slate-950"
              id="mcp-schema-explorer-heading"
            >
              <Search aria-hidden="true" className="h-4 w-4 text-teal-700" />
              Schema explorer
            </h3>
            <p className="mt-1 text-sm text-slate-600">
              Search tools by name and schema properties. Unsupported schema constructs stay visible
              and never execute.
            </p>
          </div>

          <label className="block space-y-1 text-sm">
            <span className="font-medium text-slate-700">Search tools and properties</span>
            <input
              aria-label="Search tools and schema properties"
              className="min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-slate-950"
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="tool name or property"
              type="search"
              value={searchQuery}
            />
          </label>

          {matchingTools.length > 0 ? (
            <div className="rounded-md border border-slate-200 p-3">
              <p className="text-sm font-medium text-slate-700">Matching tools</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {matchingTools.map((entry) => (
                  <Button
                    key={entry.name}
                    onClick={() => selectTool(entry)}
                    type="button"
                    variant={entry.name === selectedTool ? "primary" : "secondary"}
                  >
                    {entry.name}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="grid gap-4 lg:grid-cols-[0.8fr_1.2fr]">
            <div className="space-y-4">
              <label className="space-y-1 text-sm">
                <span className="font-medium text-slate-700">Tool</span>
                <select
                  className="min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-slate-950"
                  onChange={(event) => {
                    const nextTool = event.target.value as McpToolName;
                    const contract =
                      findMcpTool(nextTool) ?? tools.find((entry) => entry.name === nextTool);
                    if (contract !== undefined) selectTool(contract);
                  }}
                  value={tool.name}
                >
                  {tools.map((contract) => (
                    <option key={contract.name} value={contract.name}>
                      {contract.name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="rounded-md border border-slate-200 p-4">
                <h3 className="flex items-center gap-2 font-medium text-slate-950">
                  <CircleDollarSign aria-hidden="true" className="h-4 w-4 text-teal-700" />
                  Budget controls
                </h3>
                <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
                  <label className="space-y-1 text-sm">
                    <span className="font-medium text-slate-700">Max amount</span>
                    <input
                      className="min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-slate-950"
                      onChange={(event) => setMaxAmount(event.target.value)}
                      value={maxAmount}
                    />
                  </label>
                  <label className="space-y-1 text-sm">
                    <span className="font-medium text-slate-700">Max calls</span>
                    <input
                      className="min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-slate-950"
                      min={1}
                      onChange={(event) => setMaxCalls(Number(event.target.value))}
                      type="number"
                      value={maxCalls}
                    />
                  </label>
                </div>
                <p className="mt-3 text-xs leading-5 text-slate-600">
                  Local controls model client-side spending limits before a paid resource call is
                  attempted.
                </p>
              </div>

              <div className="rounded-md border border-slate-200 p-4">
                <h3 className="font-medium text-slate-950">Deterministic errors</h3>
                <div className="mt-3 space-y-2">
                  {tool.deterministicErrors.length === 0 ? (
                    <p className="text-xs text-slate-600">
                      No deterministic errors are published for this capability.
                    </p>
                  ) : null}
                  {tool.deterministicErrors.map((error) => (
                    <div key={error.code} className="rounded border border-slate-200 px-3 py-2">
                      <Badge tone={error.code.includes("FAILED") ? "danger" : "warning"}>
                        {error.code}
                      </Badge>
                      <p className="mt-2 text-xs leading-5 text-slate-600">{error.message}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-4">
              <SchemaSection
                fields={inputFields}
                matches={inputMatches}
                title="Input schema"
                toolInputSchema={tool.inputSchema}
              />
              <SchemaSection
                fields={outputFields}
                matches={outputMatches}
                title="Output schema"
                toolInputSchema={tool.outputSchema}
              />

              <div className="rounded-md border border-slate-200 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 font-medium text-slate-950">
                    <Sparkles aria-hidden="true" className="h-4 w-4 text-teal-700" />
                    Local example
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    <Button onClick={generateExample} type="button" variant="secondary">
                      Generate example
                    </Button>
                    <Button onClick={recordPreview} type="button" variant="secondary">
                      Record preview
                    </Button>
                  </div>
                </div>
                <p className="mt-2 text-xs leading-5 text-slate-600">
                  Examples are generated locally from the schema and never invoke a tool.
                </p>
                {example === "" ? null : <JsonBlock value={safeParse(example)} />}
              </div>
            </div>
          </div>
        </section>

        <section
          aria-labelledby="mcp-history-heading"
          className="space-y-3 border-t border-slate-200 pt-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3
                className="flex items-center gap-2 font-semibold text-slate-950"
                id="mcp-history-heading"
              >
                <History aria-hidden="true" className="h-4 w-4 text-teal-700" />
                Invocation history
              </h3>
              <p className="mt-1 text-sm text-slate-600">
                Recent local entries keep tool name, time, duration, and outcome. Credentials and
                payment fields are redacted before storage.
              </p>
            </div>
            <Button
              disabled={history.length === 0}
              onClick={clearHistory}
              type="button"
              variant="secondary"
            >
              <Trash2 aria-hidden="true" className="h-4 w-4" />
              Clear history
            </Button>
          </div>

          {historyNotice !== "" ? (
            <p
              className="rounded-md border border-teal-200 bg-teal-50 p-3 text-sm text-teal-900"
              role="status"
            >
              {historyNotice}
            </p>
          ) : null}

          {history.length === 0 ? (
            <p className="text-sm text-slate-600">No local MCP invocation history is stored.</p>
          ) : (
            <ul className="space-y-2">
              {history.map((entry) => (
                <li
                  className="flex flex-col gap-2 rounded-md border border-slate-200 p-3 sm:flex-row sm:items-center sm:justify-between"
                  key={entry.id}
                >
                  <div className="min-w-0 space-y-1">
                    <p className="break-all text-sm font-medium text-slate-950">{entry.toolName}</p>
                    <p className="text-xs text-slate-600">
                      {entry.startedAt} · {entry.durationMs} ms · {entry.outcome}
                    </p>
                  </div>
                  <Button
                    aria-label={`Reopen ${entry.toolName} preview`}
                    onClick={() => reopenEntry(entry)}
                    type="button"
                    variant="secondary"
                  >
                    <Eye aria-hidden="true" className="h-4 w-4" />
                    Reopen preview
                  </Button>
                </li>
              ))}
            </ul>
          )}

          {reopenedPreview !== null ? (
            <div
              className="rounded-md border border-slate-200 p-4"
              role="region"
              aria-label="Reopened request preview"
            >
              <p className="text-sm font-medium text-slate-950">
                Reopened request preview · {reopenedPreview.toolName}
              </p>
              <p className="mt-1 text-xs text-slate-600">
                Read-only preview. Reopening history never invokes the tool.
              </p>
              <JsonBlock value={reopenedPreview.request} />
            </div>
          ) : null}
        </section>
      </CardBody>
    </Card>
  );
}

function SchemaSection({
  fields,
  matches,
  title,
  toolInputSchema
}: {
  fields: McpSchemaField[];
  matches: Array<{ context: string[]; field: McpSchemaField }>;
  title: string;
  toolInputSchema: JsonObject;
}) {
  return (
    <div className="min-w-0">
      <h3 className="flex items-center gap-2 font-medium text-slate-950">
        <FileJson aria-hidden="true" className="h-4 w-4 text-blue-700" />
        {title}
      </h3>
      {matches.length > 0 ? (
        <div className="mt-2 space-y-1 rounded-md border border-teal-200 bg-teal-50 p-3">
          <p className="text-xs font-medium uppercase text-teal-800">Search matches</p>
          {matches.map((match) => (
            <p
              className="break-all text-xs text-teal-950"
              key={`${match.field.path}-${match.field.name}`}
            >
              <span className="font-mono">{match.field.path}</span> · {match.field.type}
              {match.context.length > 0 ? ` · context: ${match.context.join(" > ")}` : ""}
            </p>
          ))}
        </div>
      ) : null}
      <div className="mt-2 min-w-0 overflow-x-auto rounded-md border border-slate-200 p-3">
        {fields.length === 0 ? (
          <p className="text-xs text-slate-600">No schema fields are declared.</p>
        ) : (
          <SchemaFieldList fields={fields} />
        )}
      </div>
      <details className="mt-2">
        <summary className="cursor-pointer text-xs font-medium text-slate-600">Raw schema</summary>
        <JsonBlock value={toolInputSchema} />
      </details>
    </div>
  );
}

function SchemaFieldList({ fields }: { fields: McpSchemaField[] }) {
  return (
    <ul className="space-y-2 text-xs">
      {fields.map((field) => (
        <li key={field.path} className="min-w-0">
          <div className="flex flex-wrap items-center gap-1 break-all">
            <span className="font-mono font-medium text-slate-950">{field.path}</span>
            <span className="text-slate-600">{field.type}</span>
            {field.required ? <Badge tone="info">required</Badge> : null}
            {field.unsupported ? <Badge tone="warning">unsupported</Badge> : null}
          </div>
          {field.description ? <p className="mt-1 text-slate-600">{field.description}</p> : null}
          {field.note ? <p className="mt-1 text-amber-700">{field.note}</p> : null}
          {field.enumValues && field.enumValues.length > 0 ? (
            <p className="mt-1 break-all text-slate-600">Values: {field.enumValues.join(", ")}</p>
          ) : null}
          {field.children.length > 0 ? (
            <div className="mt-2 border-l border-slate-200 pl-3">
              <SchemaFieldList fields={field.children} />
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function safeParse(value: string) {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

function Metadata({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-slate-200 p-3">
      <p className="text-xs font-medium uppercase text-slate-500">{label}</p>
      <p className="mt-1 break-words text-sm font-medium text-slate-950">{value}</p>
    </div>
  );
}

function JsonBlock({ value }: { value: unknown }) {
  return (
    <pre className="mt-2 max-h-80 overflow-auto rounded-md bg-slate-950 p-4 text-xs leading-5 text-slate-100">
      <code>{JSON.stringify(value, null, 2)}</code>
    </pre>
  );
}

function EditableJsonBlock({ schema }: { schema: JsonObject }) {
  const generated = useMemo(() => generateSchemaExample(schema), [schema]);
  const [text, setText] = useState(() => prettyJson(generated));
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="mt-1 space-y-1">
      {error && <p className="text-xs text-red-600">{error}</p>}
      <textarea
        className="max-h-80 w-full rounded-md border border-slate-300 bg-slate-950 p-3 font-mono text-xs leading-5 text-slate-100"
        onChange={(e) => {
          const val = e.target.value;
          setText(val);
          try {
            JSON.parse(val);
            setError(null);
          } catch (err: any) {
            setError(err.message);
          }
        }}
        rows={6}
        value={text}
      />
    </div>
  );
}
