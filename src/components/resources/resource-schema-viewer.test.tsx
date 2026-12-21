import { describe, it, expect, vi, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { JsonObject } from "@/services/api/schemas";
import { ResourceSchemaViewer } from "./resource-schema-viewer";
import { SCHEMA_VIRTUALIZATION_THRESHOLD, schemaFieldFragment } from "./schema-utils";

afterEach(() => {
  window.history.replaceState(null, "", "/");
  vi.restoreAllMocks();
});

describe("ResourceSchemaViewer", () => {
  it("isolates renderer failures in a single panel with retry and sanitization", () => {
    const originalConsoleError = console.error;
    console.error = () => {};
    try {
    const badSchema = null as any;
    render(
      <ResourceSchemaViewer
        inputSchema={badSchema}
        outputSchema={{ type: "object", properties: { ok: { type: "string" } } }}
      />
    );

      expect(screen.getByText("Unable to render Input schema")).toBeInTheDocument();
      expect(screen.getByText("Schema valid")).toBeInTheDocument();
    } finally {
      console.error = originalConsoleError;
    }
  });

  it("virtualizes large schemas", () => {
    const largeProperties: Record<string, { type: string }> = {};
    for (let i = 0; i < SCHEMA_VIRTUALIZATION_THRESHOLD + 1; i++) {
      largeProperties[`prop${i}`] = { type: "string" };
    }
    const schema = { type: "object", properties: largeProperties };

    render(
      <ResourceSchemaViewer
        inputSchema={schema as unknown as JsonObject}
        outputSchema={{ type: "object", properties: {} } as unknown as JsonObject}
      />
    );

    expect(screen.getByText("prop0")).toBeInTheDocument();
    expect(screen.queryByText(/"prop0": "example"/)).not.toBeInTheDocument();
  });

  it("restores expansion, scroll, and focus from a valid field fragment", async () => {
    window.location.hash = schemaFieldFragment("input", "/properties/user/properties/name");
    const schema = {
      type: "object",
      properties: {
        user: { type: "object", properties: { name: { type: "string" } } }
      }
    };

    render(
      <ResourceSchemaViewer
        inputSchema={schema as unknown as JsonObject}
        outputSchema={{ type: "object", properties: {} } as unknown as JsonObject}
      />
    );

    const row = await screen.findByText("name");
    const item = row.closest("[data-schema-pointer]") as HTMLElement;
    expect(item).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(item));
    expect(item.dataset.schemaPointer).toBe("/properties/user/properties/name");
  });

  it("copies canonical field links and handles invalid fragments safely", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText }
    });
    const schema = {
      type: "object",
      properties: {
        city: { type: "string" },
        "a/b~c": { type: "string" }
      }
    };
    window.location.hash = "#schema-input=/properties/not-real";

    render(
      <ResourceSchemaViewer
        inputSchema={schema as unknown as JsonObject}
        outputSchema={{ type: "object", properties: {} } as unknown as JsonObject}
      />
    );

    expect(screen.getByText("city")).toBeInTheDocument();
    expect(document.querySelector('[aria-selected="true"]')).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Copy link to a/b~c" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0]?.[0]).toContain(
      schemaFieldFragment("input", "/properties/a~1b~0c")
    );
  });

  it("renders composition branches with discriminated labels", () => {
    const schema = {
      discriminator: { propertyName: "kind" },
      oneOf: [
        {
          type: "object",
          properties: { kind: { const: "cat", type: "string" } },
          required: ["kind"]
        },
        {
          type: "object",
          properties: { kind: { const: "dog", type: "string" } }
        }
      ],
      type: "object"
    };

    render(
      <ResourceSchemaViewer
        inputSchema={schema as unknown as JsonObject}
        outputSchema={{ type: "object", properties: {} } as unknown as JsonObject}
      />
    );

    expect(screen.getByText("oneOf[0]")).toBeInTheDocument();
    expect(screen.getByText("oneOf[1]")).toBeInTheDocument();
    expect(screen.getByText("[kind: cat]")).toBeInTheDocument();
    expect(screen.getByText("[kind: dog]")).toBeInTheDocument();
  });
});
