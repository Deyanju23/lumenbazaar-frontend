"use client";

import { CheckCircle2, ChevronDown, ChevronRight, Clipboard, TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  SCHEMA_VIRTUALIZATION_THRESHOLD,
  buildExampleFromSchema,
  flattenSchemaForVirtualization,
  parseSchemaFieldFragment,
  prettyJson,
  resolveSchemaFieldLink,
  schemaFieldFragment,
  validateResourceSchemas,
  type FlattenedSchemaRow,
  type SchemaSection
} from "./schema-utils";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import type { JsonObject } from "@/services/api/schemas";

type ResourceSchemaViewerProps = {
  inputSchema: JsonObject;
  outputSchema: JsonObject;
};

type SchemaBoundaryProps = {
  children: ReactNode;
  panelName: string;
};

type SchemaBoundaryState = {
  hasError: boolean;
  error: unknown;
  errorKey: number;
};

class SchemaErrorBoundary extends Component<SchemaBoundaryProps, SchemaBoundaryState> {
  state: SchemaBoundaryState = { hasError: false, error: null, errorKey: 0 };

  static getDerivedStateFromError(error: unknown): Partial<SchemaBoundaryState> {
    return { hasError: true, error };
  }

  handleRetry = () => {
    this.setState((prev) => ({ hasError: false, error: null, errorKey: prev.errorKey + 1 }));
  };

  render() {
    if (this.state.hasError) {
      const sanitized = sanitizeSchemaError(this.state.error);
      return (
        <div key={this.state.errorKey} className="space-y-3">
          <ErrorState
            code={sanitized.diagnosticCode}
            description={sanitized.message}
            onRetry={this.handleRetry}
            title={`Unable to render ${this.props.panelName}`}
          />
        </div>
      );
    }
    return this.props.children;
  }
}

export function ResourceSchemaViewer({ inputSchema, outputSchema }: ResourceSchemaViewerProps) {
  const [copied, setCopied] = useState<string | null>(null);
  const status = validateResourceSchemas(inputSchema, outputSchema);
  const inputExample = buildExampleFromSchema(inputSchema);
  const outputExample = buildExampleFromSchema(outputSchema);

  async function copy(label: string, value: JsonObject) {
    await navigator.clipboard.writeText(prettyJson(value));
    setCopied(label);
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-950">Schemas</h2>
          <p className="mt-1 text-sm text-slate-600">
            Input and output contracts for this resource.
          </p>
        </div>
        <Badge tone={status.messages.length === 0 ? "success" : "warning"}>
          {status.messages.length === 0 ? (
            <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />
          ) : (
            <TriangleAlert aria-hidden="true" className="h-3.5 w-3.5" />
          )}
          {status.messages.length === 0 ? "Schema valid" : "Schema warning"}
        </Badge>
      </CardHeader>
      <CardBody className="space-y-4">
        {status.messages.length > 0 ? (
          <ul className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            {status.messages.map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        ) : null}
        <div className="grid gap-4 xl:grid-cols-2">
          <SchemaErrorBoundary panelName="Input schema">
          <SchemaPanel
            copied={copied === "input"}
            label="Input schema"
            onCopy={() => void copy("input", inputExample)}
            schema={inputSchema}
            section="input"
          />
          </SchemaErrorBoundary>
          <SchemaErrorBoundary panelName="Output schema">
          <SchemaPanel
            copied={copied === "output"}
            label="Output schema"
            onCopy={() => void copy("output", outputExample)}
            schema={outputSchema}
            section="output"
          />
          </SchemaErrorBoundary>
        </div>
      </CardBody>
    </Card>
  );
}

function SchemaPanel({
  copied,
  label,
  onCopy,
  schema,
  section
}: {
  copied: boolean;
  label: string;
  onCopy: () => void;
  schema: JsonObject;
  section: SchemaSection;
}) {
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const [activePointer, setActivePointer] = useState<string | null>(null);
  const [pendingPointer, setPendingPointer] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState<string | null>(null);
  const sectionRef = useRef<HTMLElement | null>(null);

  const isLarge = useMemo(() => {
    if (!schema.properties || typeof schema.properties !== "object") return false;
    return Object.keys(schema.properties).length > SCHEMA_VIRTUALIZATION_THRESHOLD;
  }, [schema]);

  const flattened = useMemo(
    () => flattenSchemaForVirtualization(schema, expandedPaths, searchQuery),
    [schema, expandedPaths, searchQuery]
  );

  useEffect(() => {
    function applyHash() {
      if (typeof window === "undefined") return;
      const parsed = parseSchemaFieldFragment(window.location.hash);
      if (parsed === null) return;
      if (parsed.section !== section) return;

      const resolved = resolveSchemaFieldLink(schema, parsed.pointer);
      if (resolved === null) {
        setActivePointer(null);
        setPendingPointer(null);
        return;
      }

      setExpandedPaths((previous) => {
        const next = new Set(previous);
        for (const path of resolved.expansionPaths) next.add(path);
        return next;
      });
      setActivePointer(resolved.pointer);
      setPendingPointer(resolved.pointer);
    }

    applyHash();
    window.addEventListener("hashchange", applyHash);
    return () => window.removeEventListener("hashchange", applyHash);
  }, [schema, section]);

  useEffect(() => {
    if (pendingPointer === null || sectionRef.current === null) return;
    const nodes = Array.from(
      sectionRef.current.querySelectorAll<HTMLElement>("[data-schema-pointer]")
    );
    const target = nodes.find((node) => node.dataset.schemaPointer === pendingPointer);
    if (target === undefined) return;
    if (typeof target.scrollIntoView === "function") {
      target.scrollIntoView({ block: "center" });
    }
    target.focus({ preventScroll: true });
    setPendingPointer(null);
  }, [pendingPointer, flattened]);

  function togglePath(path: string) {
    const next = new Set(expandedPaths);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    setExpandedPaths(next);
  }

  async function copyFieldLink(pointer: string) {
    const fragment = schemaFieldFragment(section, pointer);
    const href = `${window.location.origin}${window.location.pathname}${window.location.search}${fragment}`;
    await navigator.clipboard.writeText(href);
    setCopiedLink(pointer);
  }

  return (
    <section
      className="rounded-md border border-slate-200 bg-slate-950 text-white"
      data-schema-section={section}
      ref={sectionRef}
    >
      <div className="flex items-center justify-between gap-3 border-b border-slate-700 px-4 py-3">
        <h3 className="text-sm font-semibold">{label}</h3>
        <Button
          aria-label={`Copy ${label} example`}
          className="border-slate-600 bg-slate-900 text-white hover:bg-slate-800"
          onClick={onCopy}
          type="button"
          variant="secondary"
        >
          <Clipboard aria-hidden="true" className="h-4 w-4" />
          {copied ? "Copied" : "Copy example"}
        </Button>
      </div>
      {isLarge ? (
        <div className="px-4 pt-3">
          <input
            aria-label={`Search ${label} fields`}
            className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search fields..."
            type="search"
            value={searchQuery}
          />
        </div>
      ) : null}
      <div className="max-h-96 overflow-y-auto p-4">
        <div role="tree">
          {flattened.map((row) => (
            <SchemaRow
              active={activePointer === row.pointer}
              copied={copiedLink === row.pointer}
              expanded={expandedPaths.has(row.path)}
              key={`${row.pointer}:${row.path}`}
              onCopyLink={() => void copyFieldLink(row.pointer)}
              onToggle={() => togglePath(row.path)}
              row={row}
              section={section}
            />
          ))}
        </div>
      </div>
    </section>
  );
}

function SchemaRow({
  active,
  copied,
  expanded,
  onCopyLink,
  onToggle,
  row,
  section
}: {
  active: boolean;
  copied: boolean;
  expanded: boolean;
  onCopyLink: () => void;
  onToggle: () => void;
  row: FlattenedSchemaRow;
  section: SchemaSection;
}) {
  const expandable = row.type === "object" || row.type === "union";

  return (
    <div
      aria-level={row.depth + 1}
      aria-selected={active}
      className={`flex scroll-mt-24 flex-wrap items-center gap-1 rounded px-1 py-0.5 font-mono text-xs outline-none focus:ring-2 focus:ring-teal-400 ${
        active ? "bg-slate-800 ring-2 ring-teal-400" : ""
      }`}
      data-schema-pointer={row.pointer}
      id={`schema-${section}-${row.pointer.replace(/[^a-zA-Z0-9_-]/g, "_")}`}
      role="treeitem"
      style={{ paddingLeft: `${row.depth * 16}px` }}
      tabIndex={-1}
    >
      {expandable && row.branch === undefined ? (
        <button
          aria-expanded={expanded}
          aria-label={`${expanded ? "Collapse" : "Expand"} ${row.key}`}
          className="p-0.5"
          onClick={onToggle}
          type="button"
        >
          {expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        </button>
      ) : (
        <span className="w-4" />
      )}
      <span className={row.branch ? "text-amber-300" : "text-teal-400"}>{row.key}</span>
      {row.required ? (
        <span aria-label="Required" className="text-rose-300" title="Required">
          *
        </span>
      ) : null}
      <span className="text-slate-500">: {row.type}</span>
      {row.branch ? <span className="text-amber-300">({row.branch})</span> : null}
      {row.discriminator ? <span className="text-sky-300">[{row.discriminator}]</span> : null}
      {row.bounded ? <span className="text-amber-300">[bounded]</span> : null}
      <button
        aria-label={`Copy link to ${row.key}`}
        className="ml-auto rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
        onClick={onCopyLink}
        title="Copy link"
        type="button"
      >
        <Clipboard aria-hidden="true" className="h-3 w-3" />
        {copied ? <span className="sr-only">Copied</span> : null}
      </button>
    </div>
  );
}
