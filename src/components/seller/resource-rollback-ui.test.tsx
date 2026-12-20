import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { demoResources } from "@/fixtures/lumenbazaar";
import { resetDemoResourceRollbackStore } from "@/services/resource-rollback";

import { SellerResourceList } from "./seller-resource-list";

const mocks = vi.hoisted(() => ({
  loadSnapshot: vi.fn()
}));

vi.mock("@/config/runtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/config/runtime")>();

  return {
    ...actual,
    loadRuntimeConfig: () => ({ ...actual.loadRuntimeConfig(), environment: "demo" as const })
  };
});

vi.mock("@/services/payments", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/payments")>();

  return { ...actual, loadSellerResourceSnapshot: mocks.loadSnapshot };
});

vi.mock("./seller-session-provider", () => ({
  useSellerSession: () => ({ canMutate: true })
}));

const active = demoResources[0]!;

function renderList() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  return render(<SellerResourceList sellerId={active.sellerId} />, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )
  });
}

describe("Seller resource rollback controls", () => {
  beforeEach(() => {
    resetDemoResourceRollbackStore();
    mocks.loadSnapshot.mockReset();
    mocks.loadSnapshot.mockResolvedValue({
      fetchedAt: "2026-12-20T00:00:00.000Z",
      resources: [active],
      source: "demo" as const
    });
  });

  it("shows eligible versions, a field-level diff, and requires exact confirmation", async () => {
    const user = userEvent.setup();
    renderList();

    await user.click(await screen.findByRole("button", { name: /Rollback Paid Weather API/i }));
    expect(screen.getByRole("dialog", { name: "Confirm resource rollback" })).toBeInTheDocument();
    expect(screen.getByText(/Target version:/i)).toBeInTheDocument();
    expect(screen.getByText(/Current version · not eligible for rollback/i)).toBeInTheDocument();
    expect(screen.getByText(/Field-level diff for target version/i)).toBeInTheDocument();

    const confirm = screen.getByRole("button", { name: "Confirm rollback" });
    expect(confirm).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: /Confirm rollback to version/i }));
    expect(confirm).toBeEnabled();

    await user.click(confirm);
    expect(await screen.findByText(/was rolled back to version/i)).toBeInTheDocument();
    await waitFor(() => expect(mocks.loadSnapshot.mock.calls.length).toBeGreaterThan(1));
  });

  it("leaves the current view unchanged when rollback fails", async () => {
    const user = userEvent.setup();
    renderList();

    await user.click(await screen.findByRole("button", { name: /Rollback Paid Weather API/i }));
    const targetRadio = screen
      .getAllByRole("radio")
      .find((radio) => !(radio as HTMLInputElement).disabled)!;
    await user.click(targetRadio);
    await user.click(screen.getByRole("checkbox", { name: /Confirm rollback to version/i }));

    const rollbackModule = await import("@/services/resource-rollback");
    const spy = vi.spyOn(rollbackModule, "rollbackResource").mockRejectedValueOnce(
      new rollbackModule.ResourceRollbackError({
        code: "TARGET_NOT_ELIGIBLE",
        message: "The selected target version is not eligible for rollback."
      })
    );
    await user.click(screen.getByRole("button", { name: "Confirm rollback" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("TARGET_NOT_ELIGIBLE");
    expect(screen.getByRole("dialog", { name: "Confirm resource rollback" })).toBeInTheDocument();
    spy.mockRestore();
  });
});
