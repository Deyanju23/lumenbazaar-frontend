import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { demoResources } from "@/fixtures/lumenbazaar";
import { MotionProvider } from "@/hooks/motion-context";
import type { ResourceUnpublishImpactSummary } from "@/services/seller-dashboard";

import { SellerResourceList } from "./seller-resource-list";
import { SellerSessionProvider } from "./seller-session-provider";

const mocks = vi.hoisted(() => ({
  disable: vi.fn(),
  loadImpact: vi.fn(),
  loadSnapshot: vi.fn(),
  restore: vi.fn()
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

vi.mock("@/services/seller-dashboard", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/seller-dashboard")>();

  return { ...actual, loadResourceUnpublishImpact: mocks.loadImpact };
});

vi.mock("@/services/resource-lifecycle", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/resource-lifecycle")>();

  return {
    ...actual,
    resourceLifecycleCoordinator: {
      disable: mocks.disable,
      restore: mocks.restore
    }
  };
});

const active = demoResources[0]!;

function summary(
  overrides: Partial<ResourceUnpublishImpactSummary> = {}
): ResourceUnpublishImpactSummary {
  return {
    categories: [
      {
        key: "activeStatus",
        label: "Active status",
        status: "affected",
        summary: "Resource is active."
      },
      {
        key: "recentPaidActivity",
        label: "Recent paid activity",
        status: "none",
        summary: "No recent activity."
      },
      {
        key: "webhook",
        label: "Webhook delivery",
        status: "unknown",
        summary: "Impact is unknown."
      },
      {
        key: "discovery",
        label: "Discovery listing",
        status: "affected",
        summary: "Listing will be removed."
      }
    ],
    observedAt: "2026-12-21T10:00:00.000Z",
    resourceId: active.id,
    resourceStatus: "active",
    resourceUpdatedAt: active.updatedAt,
    unknownCategoryKeys: [],
    ...overrides
  };
}

describe("SellerResourceList unpublish impact preview", () => {
  beforeEach(() => {
    installMatchMedia();
    mocks.disable.mockReset();
    mocks.loadImpact.mockReset();
    mocks.loadSnapshot.mockReset();
    mocks.loadSnapshot.mockResolvedValue({
      fetchedAt: "2026-12-21T09:00:00.000Z",
      resources: [active],
      source: "demo" as const
    });
  });

  it("opens a read-only preview without changing resource state", async () => {
    mocks.loadImpact.mockResolvedValue({ status: "available", summary: summary() });
    const user = userEvent.setup();
    renderList();

    await user.click(await screen.findByRole("button", { name: /Disable Paid Weather API/i }));

    expect(
      await screen.findByRole("heading", { name: "Unpublish impact preview" })
    ).toBeInTheDocument();
    expect(await screen.findByText("Resource is active.")).toBeInTheDocument();
    expect(screen.getByText("Unknown")).toBeInTheDocument();
    expect(mocks.loadImpact).toHaveBeenCalledWith(
      active.id,
      expect.objectContaining({
        mode: "demo",
        resource: expect.objectContaining({ id: active.id })
      })
    );
    expect(mocks.disable).not.toHaveBeenCalled();
  });

  it("blocks confirmation for a stale preview until refresh", async () => {
    mocks.loadImpact
      .mockResolvedValueOnce({
        status: "available",
        summary: summary({ resourceUpdatedAt: "2026-12-20T09:00:00.000Z" })
      })
      .mockResolvedValueOnce({ status: "available", summary: summary() });
    const user = userEvent.setup();
    renderList();

    await user.click(await screen.findByRole("button", { name: /Disable Paid Weather API/i }));
    await user.type(screen.getByLabelText("Reason"), "duplicate listing");
    await user.click(screen.getByRole("checkbox"));

    expect(await screen.findByText(/This preview is stale/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Disable discovery/i })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Refresh preview" }));

    await waitFor(() =>
      expect(screen.queryByText(/This preview is stale/i)).not.toBeInTheDocument()
    );
    expect(screen.getByRole("button", { name: /Disable discovery/i })).toBeEnabled();
  });

  it("renders idle resource summaries with no impact", async () => {
    mocks.loadImpact.mockResolvedValue({
      status: "available",
      summary: summary({
        categories: [
          {
            key: "activeStatus",
            label: "Active status",
            status: "none",
            summary: "This resource is not active, so buyers are not affected."
          },
          {
            key: "recentPaidActivity",
            label: "Recent paid activity",
            status: "none",
            summary: "No recent paid activity is recorded for this resource."
          },
          {
            key: "webhook",
            label: "Webhook delivery",
            status: "none",
            summary: "No webhook deliveries are expected for an inactive resource."
          },
          {
            key: "discovery",
            label: "Discovery listing",
            status: "none",
            summary: "The resource is already absent from discovery."
          }
        ],
        resourceStatus: "draft"
      })
    });
    const user = userEvent.setup();
    renderList();

    await user.click(await screen.findByRole("button", { name: /Disable Paid Weather API/i }));

    expect(
      await screen.findByText("No recent paid activity is recorded for this resource.")
    ).toBeInTheDocument();
    expect(screen.getAllByText("No impact")).toHaveLength(4);
  });

  it("blocks confirmation when the impact summary is unavailable", async () => {
    mocks.loadImpact.mockResolvedValue({ status: "unavailable" });
    const user = userEvent.setup();
    renderList();

    await user.click(await screen.findByRole("button", { name: /Disable Paid Weather API/i }));
    await user.type(screen.getByLabelText("Reason"), "duplicate listing");
    await user.click(screen.getByRole("checkbox"));

    expect(await screen.findByText(/Impact preview is unavailable/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Disable discovery/i })).toBeDisabled();
    expect(mocks.disable).not.toHaveBeenCalled();
  });
});

function installMatchMedia() {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      addEventListener: vi.fn(),
      matches: false,
      media: query,
      removeEventListener: vi.fn()
    })),
    writable: true
  });
}

function renderList() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } }
  });

  return render(<SellerResourceList sellerId="seller_atlas_weather" />, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <MotionProvider>
        <SellerSessionProvider>
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        </SellerSessionProvider>
      </MotionProvider>
    )
  });
}
