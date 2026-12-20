import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { McpToolInspector } from "./mcp-tool-inspector";

vi.mock("@/config/runtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/config/runtime")>();

  return {
    ...actual,
    loadRuntimeConfig: () => ({ ...actual.loadRuntimeConfig(), environment: "demo" as const })
  };
});

describe("McpToolInspector", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("searches tool schemas and generates examples without invoking tools", async () => {
    const user = userEvent.setup();
    render(<McpToolInspector />);

    expect(screen.getByRole("heading", { name: /MCP tool inspector/i })).toBeInTheDocument();
    expect(screen.getByText("input.q")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Search tools and schema properties"), "limit");
    expect(screen.getByText(/Search matches/i)).toBeInTheDocument();
    expect(screen.getAllByText(/input\.limit/).length).toBeGreaterThan(0);

    await user.clear(screen.getByLabelText("Search tools and schema properties"));
    await user.type(
      screen.getByLabelText("Search tools and schema properties"),
      "inspect_resource"
    );
    expect(screen.getByRole("button", { name: "inspect_resource" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Generate example" }));
    expect(screen.getByText(/Local example/i)).toBeInTheDocument();
  });

  it("stores a redacted preview, reopens it read-only, and clears history", async () => {
    const user = userEvent.setup();
    render(<McpToolInspector />);

    await user.click(screen.getByRole("button", { name: "Record preview" }));
    expect(await screen.findByText(/Saved a redacted local preview/i)).toBeInTheDocument();
    expect(screen.getAllByText(/search_paid_resources/).length).toBeGreaterThan(0);

    await user.click(screen.getByRole("button", { name: /Reopen search_paid_resources preview/i }));
    expect(screen.getByText(/Reopening history never invokes the tool/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Clear history/i }));
    await waitFor(() =>
      expect(screen.getByText(/Invocation history cleared/i)).toBeInTheDocument()
    );
    expect(screen.getByText(/No local MCP invocation history/i)).toBeInTheDocument();
  });
});
