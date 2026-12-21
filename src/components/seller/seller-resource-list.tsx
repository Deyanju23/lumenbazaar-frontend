"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Copy, Eye, History, Pencil, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { DataFreshnessBadge } from "@/components/ui/data-freshness-badge";
import { EmptyState, ErrorState } from "@/components/ui/surfaces";
import { isDemoMode, loadRuntimeConfig } from "@/config/runtime";
import type { Resource, ResourceStatus } from "@/services/api/schemas";
import { queryKeys } from "@/services/api/query";
import { formatPaymentAmount, loadSellerResourceSnapshot, shortHash } from "@/services/payments";
import {
  loadResourceUnpublishImpact,
  type ResourceUnpublishImpactSummary
} from "@/services/seller-dashboard";
import {
  ResourceLifecycleError,
  resourceLifecycleCoordinator,
  type ResourceLifecycleAction
} from "@/services/resource-lifecycle";
import {
  diffResourceVersions,
  isOwnedResource,
  listResourceVersions,
  ResourceRollbackError,
  rollbackResource,
  type ResourceVersion
} from "@/services/resource-rollback";
import { emptyStateForCollection, normalizeUiError } from "@/services/ui-state";

import { useSellerSession } from "./seller-session-provider";

const statusOptions: Array<{ label: string; value: ResourceStatus | "all" }> = [
  { label: "All", value: "all" },
  { label: "Active", value: "active" },
  { label: "Draft", value: "draft" },
  { label: "Inactive", value: "inactive" }
];

type LifecycleDialog = {
  action: ResourceLifecycleAction;
  resource: Resource;
};

type ImpactPreviewState =
  | { state: "loading" }
  | {
      state: "available";
      previewedUpdatedAt: string;
      summary: ResourceUnpublishImpactSummary;
    }
  | { state: "unavailable" };

export function SellerResourceList({ sellerId = "seller_atlas_weather" }: { sellerId?: string }) {
  const mode = loadRuntimeConfig().environment;
  const demo = isDemoMode(mode);
  const { canMutate } = useSellerSession();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<ResourceStatus | "all">("all");
  const [dialog, setDialog] = useState<LifecycleDialog | null>(null);
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [ineligibleIds, setIneligibleIds] = useState<Set<string>>(new Set());
  const [rollbackDialog, setRollbackDialog] = useState<{
    resource: Resource;
    versions: ResourceVersion[];
  } | null>(null);
  const [rollbackTarget, setRollbackTarget] = useState("");
  const [rollbackConfirmed, setRollbackConfirmed] = useState(false);
  const [rollbackPending, setRollbackPending] = useState(false);
  const [rollbackError, setRollbackError] = useState<{ code: string; message: string } | null>(
    null
  );
  const emptyState = emptyStateForCollection("resources");
  const filters = { mode, sellerId, status };
  const {
    data,
    error: queryError,
    isLoading,
    refetch
  } = useQuery({
    queryFn: () =>
      loadSellerResourceSnapshot(
        { sellerId, ...(status === "all" ? {} : { status }) },
        undefined,
        mode
      ),
    queryKey: queryKeys.resources(filters)
  });
  const resources = data?.resources ?? [];

  if (isLoading) {
    return (
      <div className="p-6 text-sm text-slate-600" role="status">
        Loading seller resources
      </div>
    );
  }

  function loadImpactPreview(resource: Resource) {
    const requestId = impactRequestRef.current + 1;
    impactRequestRef.current = requestId;
    setImpact({ state: "loading" });

    void loadResourceUnpublishImpact(resource.id, { mode, resource }).then((result) => {
      if (impactRequestRef.current !== requestId) return;
      if (result.status === "available") {
        setImpact({
          previewedUpdatedAt: resource.updatedAt,
          state: "available",
          summary: result.summary
        });
      } else {
        setImpact({ state: "unavailable" });
      }
    });
  }

  function openDialog(action: ResourceLifecycleAction, resource: Resource) {
    setDialog({ action, resource });
    setReason("");
    setConfirmed(false);
    setError(null);
    setNotice(null);
    setImpact(null);
    if (action === "disable") {
      loadImpactPreview(resource);
    }
  }

  function closeDialog() {
    if (pendingId !== null) return;
    impactRequestRef.current += 1;
    setDialog(null);
    setError(null);
    setImpact(null);
  }

  function openRollbackDialog(resource: Resource) {
    setNotice(null);
    setRollbackError(null);
    setRollbackConfirmed(false);
    try {
      const versions = listResourceVersions(resource, sellerId, mode);
      const firstEligible = versions.find((version) => version.eligible);
      if (firstEligible === undefined) {
        setRollbackError({
          code: "TARGET_NOT_ELIGIBLE",
          message: "This resource has no eligible historical versions."
        });
      }
      setRollbackDialog({ resource, versions });
      setRollbackTarget(firstEligible?.version ?? "");
    } catch (caught) {
      const rollbackFailure =
        caught instanceof ResourceRollbackError
          ? caught
          : new ResourceRollbackError({
              code: "BACKEND_UNAVAILABLE",
              message: caught instanceof Error ? caught.message : "Versions could not be loaded."
            });
      setRollbackError({ code: rollbackFailure.code, message: rollbackFailure.message });
    }
  }

  function closeRollbackDialog() {
    if (rollbackPending) return;
    setRollbackDialog(null);
    setRollbackError(null);
    setRollbackConfirmed(false);
  }

  async function submitRollback() {
    if (rollbackDialog === null) return;
    setRollbackPending(true);
    setRollbackError(null);
    try {
      const outcome = await rollbackResource({
        confirmation: rollbackConfirmed,
        mode,
        resource: rollbackDialog.resource,
        sellerId,
        targetVersion: rollbackTarget
      });
      setRollbackDialog(null);
      setRollbackConfirmed(false);
      setNotice(`${outcome.resource.name} was rolled back to version ${outcome.targetVersion}.`);
      await queryClient.invalidateQueries({ queryKey: queryKeys.resources(filters) });
      await refetch();
    } catch (caught) {
      const rollbackFailure =
        caught instanceof ResourceRollbackError
          ? caught
          : new ResourceRollbackError({
              code: "BACKEND_UNAVAILABLE",
              message: caught instanceof Error ? caught.message : "The rollback was not confirmed."
            });
      setRollbackError({ code: rollbackFailure.code, message: rollbackFailure.message });
    } finally {
      setRollbackPending(false);
    }
  }

  async function submitMutation() {
    if (dialog === null) return;
    setPendingId(dialog.resource.id);
    setError(null);
    try {
      const input = {
        confirmation: confirmed,
        mode,
        reason,
        resource: dialog.resource
      };
      const outcome =
        dialog.action === "disable"
          ? await resourceLifecycleCoordinator.disable(input)
          : await resourceLifecycleCoordinator.restore(input);

      // Only mutate the visible list after the accepted result is applied by a
      // refetch; no optimistic status change is shown.
      setDialog(null);
      setNotice(
        `${outcome.resource.name} was ${
          outcome.action === "disable" ? "removed from discovery" : "restored to discovery"
        }.`
      );
      await queryClient.invalidateQueries({ queryKey: queryKeys.resources(filters) });
      await refetch();
    } catch (caught) {
      const lifecycleError =
        caught instanceof ResourceLifecycleError
          ? caught
          : new ResourceLifecycleError({
              code: "BACKEND_UNAVAILABLE",
              message: caught instanceof Error ? caught.message : "The change was not confirmed."
            });

      setError({ code: lifecycleError.code, message: lifecycleError.message });

      if (lifecycleError.code === "RESTORE_INELIGIBLE") {
        setIneligibleIds((current) => new Set([...current, dialog.resource.id]));
      }
      if (lifecycleError.code === "RESOURCE_CONFLICT") {
        setDialog(null);
        setNotice("This list was out of date. It has been refreshed; review the change again.");
        await queryClient.invalidateQueries({ queryKey: queryKeys.resources(filters) });
        await refetch();
      }
    } finally {
      setPendingId(null);
    }
  }

  const liveDialogResource =
    dialog === null ? undefined : resources.find((item) => item.id === dialog.resource.id);
  const currentDialogResource = liveDialogResource ?? dialog?.resource;
  const previewStale =
    impact !== null &&
    impact.state === "available" &&
    currentDialogResource !== undefined &&
    (impact.previewedUpdatedAt !== currentDialogResource.updatedAt ||
      (impact.summary.resourceUpdatedAt !== null &&
        impact.summary.resourceUpdatedAt !== currentDialogResource.updatedAt));
  const disableBlockedByPreview =
    dialog?.action === "disable" &&
    (impact === null || impact.state !== "available" || previewStale);

  return (
    <>
      <PageHeader
        actions={
          <Link
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-teal-700 bg-teal-700 px-3 py-2 text-sm font-medium text-white shadow-sm hover:bg-teal-800"
            href="/seller/new-resource"
          >
            New resource
          </Link>
        }
        description="Manage draft, active, and inactive paid resources owned by the current seller."
        title="Seller resources"
      />

      <div className="space-y-4">
        {notice !== null ? (
          <div
            className="rounded-md border border-teal-200 bg-teal-50 p-3 text-sm text-teal-900"
            role="status"
          >
            {notice}
          </div>
        ) : null}
        {data === undefined ? (
          <ErrorState
            {...normalizeUiError(queryError, {
              code: "BACKEND_UNAVAILABLE",
              description: "Seller resources could not be verified against the configured backend.",
              title: "Seller resources unavailable"
            })}
            onRetry={() => void refetch()}
          />
        ) : null}
        {data !== undefined ? (
          <Card>
            <CardBody className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div>
                <p className="break-all text-sm font-medium text-slate-950">{sellerId}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Badge tone={data.source === "api" ? "success" : "warning"}>
                    {data.source === "api" ? "Live API data" : "Explicit demo data"}
                  </Badge>
                  <DataFreshnessBadge observedAt={data.fetchedAt} source={data.source} />
                </div>
              </div>
              <div
                className="flex flex-wrap gap-2"
                role="group"
                aria-label="Filter resource status"
              >
                {statusOptions.map((option) => (
                  <Button
                    key={option.value}
                    className="min-w-20"
                    onClick={() => setStatus(option.value)}
                    type="button"
                    variant={status === option.value ? "primary" : "secondary"}
                  >
                    {option.label}
                  </Button>
                ))}
              </div>
            </CardBody>
          </Card>
        ) : null}

        {data !== undefined ? (
          resources.length === 0 ? (
            <EmptyState title={emptyState.title} description={emptyState.description} />
          ) : (
            <Card>
              <CardHeader>
                <h2 className="text-lg font-semibold text-slate-950">Resource inventory</h2>
              </CardHeader>
              <CardBody className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2 font-medium">Resource</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 font-medium">Network</th>
                      <th className="px-3 py-2 font-medium">Price</th>
                      <th className="px-3 py-2 font-medium">Last indexed</th>
                      <th className="px-3 py-2 font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {resources.map((resource) => (
                      <ResourceRow
                        duplicateHref={`/seller/new-resource?duplicateId=${resource.id}`}
                        editable={demo && canMutate}
                        key={resource.id}
                        onDisable={() => openDialog("disable", resource)}
                        onRestore={() => openDialog("restore", resource)}
                        onRollback={() => openRollbackDialog(resource)}
                        pending={pendingId === resource.id}
                        resource={resource}
                        restoreBlocked={ineligibleIds.has(resource.id)}
                        rollbackAllowed={demo && canMutate && isOwnedResource(resource, sellerId)}
                      />
                    ))}
                  </tbody>
                </table>
              </CardBody>
            </Card>
          )
        ) : null}
      </div>

      {dialog !== null ? (
        <div
          aria-label={
            dialog.action === "disable" ? "Confirm resource disable" : "Confirm resource restore"
          }
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 p-4 sm:items-center"
          role="dialog"
        >
          <Card className="w-full max-w-lg">
            <CardHeader>
              <h2 className="text-lg font-semibold text-slate-950">
                {dialog.action === "disable" ? "Remove from discovery" : "Restore to discovery"}
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                {dialog.resource.name} · version {dialog.resource.updatedAt}
              </p>
            </CardHeader>
            <CardBody className="space-y-4">
              {dialog.action === "disable" ? (
                <>
                  <p className="text-sm text-slate-700">
                    Buyers will no longer discover this resource. Already issued payment
                    authorizations are not revoked by this change.
                  </p>
                  <section
                    aria-labelledby="unpublish-impact-heading"
                    className="space-y-3 rounded-md border border-slate-200 bg-slate-50 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3
                        className="text-sm font-semibold text-slate-900"
                        id="unpublish-impact-heading"
                      >
                        Unpublish impact preview
                      </h3>
                      <Button
                        disabled={pendingId !== null || impact?.state === "loading"}
                        onClick={() => {
                          if (currentDialogResource !== undefined) {
                            loadImpactPreview(currentDialogResource);
                          }
                        }}
                        type="button"
                        variant="secondary"
                      >
                        Refresh preview
                      </Button>
                    </div>
                    <p className="text-xs text-slate-600">
                      Read-only preview. Nothing changes until you confirm this action.
                    </p>
                    {impact === null || impact.state === "loading" ? (
                      <p className="text-sm text-slate-700" role="status">
                        Loading impact preview...
                      </p>
                    ) : null}
                    {impact !== null && impact.state === "unavailable" ? (
                      <div
                        className="rounded-md border border-red-200 bg-red-50 p-2 text-sm text-red-800"
                        role="alert"
                      >
                        Impact preview is unavailable. Confirmation is disabled until the preview
                        loads from the backend.
                      </div>
                    ) : null}
                    {impact !== null && impact.state === "available" ? (
                      <>
                        {previewStale ? (
                          <div
                            className="rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900"
                            role="alert"
                          >
                            This preview is stale because the resource changed. Refresh the preview
                            before confirming.
                          </div>
                        ) : null}
                        <dl className="space-y-2">
                          {impact.summary.categories.map((category) => (
                            <div key={category.key}>
                              <dt className="text-sm font-medium text-slate-900">
                                {category.label}{" "}
                                <Badge tone={impactStatusTone(category.status)}>
                                  {impactStatusLabel(category.status)}
                                </Badge>
                              </dt>
                              <dd className="mt-1 text-xs leading-5 text-slate-600">
                                {category.summary}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </>
                    ) : null}
                  </section>
                  <label className="block space-y-1">
                    <span className="text-sm font-medium text-slate-700">Reason</span>
                    <textarea
                      className="min-h-20 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-100"
                      onChange={(event) => setReason(event.target.value)}
                      value={reason}
                    />
                  </label>
                </>
              ) : (
                <p className="text-sm text-slate-700">
                  Restoring makes an eligible inactive version discoverable again. The backend must
                  accept eligibility before the list changes.
                </p>
              )}

              <label className="flex items-start gap-2 text-sm text-slate-700">
                <input
                  checked={confirmed}
                  className="mt-1 h-4 w-4 rounded border-slate-300"
                  onChange={(event) => setConfirmed(event.target.checked)}
                  type="checkbox"
                />
                <span>
                  I understand this change applies to the current resource version and cannot be
                  undone by refreshing.
                </span>
              </label>

              {error !== null ? (
                <div
                  className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800"
                  role="alert"
                >
                  <p className="font-medium">{error.code}</p>
                  <p className="mt-1">{error.message}</p>
                </div>
              ) : null}

              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  disabled={pendingId !== null}
                  onClick={closeDialog}
                  type="button"
                  variant="secondary"
                >
                  Cancel
                </Button>
                <Button
                  disabled={
                    pendingId !== null ||
                    !confirmed ||
                    disableBlockedByPreview ||
                    (dialog.action === "disable" && reason.trim().length === 0)
                  }
                  onClick={() => void submitMutation()}
                  type="button"
                  variant={dialog.action === "disable" ? "danger" : "primary"}
                >
                  {pendingId !== null
                    ? "Submitting"
                    : dialog.action === "disable"
                      ? "Disable discovery"
                      : "Restore resource"}
                </Button>
              </div>
            </CardBody>
          </Card>
        </div>
      ) : null}

      {rollbackDialog !== null ? (
        <div
          aria-label="Confirm resource rollback"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 p-4 sm:items-center"
          role="dialog"
        >
          <Card className="max-h-[90vh] w-full max-w-2xl overflow-y-auto">
            <CardHeader>
              <h2 className="text-lg font-semibold text-slate-950">Roll back resource version</h2>
              <p className="mt-1 text-sm text-slate-600">
                {rollbackDialog.resource.name} · Target version:{" "}
                <span className="font-medium text-slate-900">
                  {rollbackTarget === "" ? "none selected" : rollbackTarget}
                </span>
              </p>
            </CardHeader>
            <CardBody className="space-y-4">
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-slate-700">Eligible versions</legend>
                {rollbackDialog.versions.map((version) => (
                  <label
                    className="flex items-start gap-2 rounded-md border border-slate-200 p-3 text-sm text-slate-700"
                    key={version.version}
                  >
                    <input
                      checked={rollbackTarget === version.version}
                      className="mt-1 h-4 w-4"
                      disabled={!version.eligible || rollbackPending}
                      name="rollback-version"
                      onChange={() => {
                        setRollbackTarget(version.version);
                        setRollbackConfirmed(false);
                      }}
                      type="radio"
                      value={version.version}
                    />
                    <span className="min-w-0">
                      <span className="block break-all font-medium text-slate-900">
                        {version.label}
                      </span>
                      <span className="block text-xs text-slate-500">
                        {version.isCurrent
                          ? "Current version · not eligible for rollback"
                          : version.eligible
                            ? "Eligible historical version"
                            : "Not eligible"}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>

              {(() => {
                const selected = rollbackDialog.versions.find(
                  (version) => version.version === rollbackTarget
                );
                const current =
                  rollbackDialog.versions.find((version) => version.isCurrent)?.resource ??
                  rollbackDialog.resource;
                if (selected === undefined) {
                  return (
                    <p className="text-sm text-slate-600">
                      Select an eligible version to compare field-level changes.
                    </p>
                  );
                }
                const changes = diffResourceVersions(current, selected.resource).filter(
                  (entry) => entry.changed
                );
                return (
                  <div className="rounded-md border border-slate-200 p-3">
                    <p className="text-sm font-medium text-slate-900">
                      Field-level diff for target version {selected.version}
                    </p>
                    {changes.length === 0 ? (
                      <p className="mt-2 text-xs text-slate-600">
                        No field differences from the current version.
                      </p>
                    ) : (
                      <ul className="mt-2 space-y-2 text-xs">
                        {changes.map((change) => (
                          <li className="rounded border border-slate-200 p-2" key={change.field}>
                            <p className="font-medium text-slate-900">{change.label}</p>
                            <p className="mt-1 break-all text-red-700">Current: {change.before}</p>
                            <p className="mt-1 break-all text-teal-700">Target: {change.after}</p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })()}

              <label className="flex items-start gap-2 text-sm text-slate-700">
                <input
                  aria-label={`Confirm rollback to version ${rollbackTarget}`}
                  checked={rollbackConfirmed}
                  className="mt-1 h-4 w-4 rounded border-slate-300"
                  disabled={rollbackPending || rollbackTarget === ""}
                  onChange={(event) => setRollbackConfirmed(event.target.checked)}
                  type="checkbox"
                />
                <span>
                  I confirm rolling back {rollbackDialog.resource.name} to target version{" "}
                  <span className="font-medium text-slate-900">{rollbackTarget || "none"}</span>.
                </span>
              </label>

              {rollbackError !== null ? (
                <div
                  className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800"
                  role="alert"
                >
                  <p className="font-medium">{rollbackError.code}</p>
                  <p className="mt-1">{rollbackError.message}</p>
                </div>
              ) : null}

              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  disabled={rollbackPending}
                  onClick={closeRollbackDialog}
                  type="button"
                  variant="secondary"
                >
                  Cancel
                </Button>
                <Button
                  disabled={rollbackPending || !rollbackConfirmed || rollbackTarget === ""}
                  onClick={() => void submitRollback()}
                  type="button"
                  variant="primary"
                >
                  {rollbackPending ? "Rolling back" : "Confirm rollback"}
                </Button>
              </div>
            </CardBody>
          </Card>
        </div>
      ) : null}
    </>
  );
}

function ResourceRow({
  duplicateHref,
  editable,
  onDisable,
  onRestore,
  onRollback,
  pending,
  resource,
  restoreBlocked,
  rollbackAllowed
}: {
  duplicateHref: string;
  editable: boolean;
  onDisable: () => void;
  onRestore: () => void;
  onRollback: () => void;
  pending: boolean;
  resource: Resource;
  restoreBlocked: boolean;
  rollbackAllowed: boolean;
}) {
  const inactive = resource.status === "inactive";

  return (
    <tr className="align-top">
      <td className="px-3 py-3">
        <div className="max-w-xs">
          <p className="font-medium text-slate-950">{resource.name}</p>
          <p className="mt-1 break-all text-xs text-slate-500">{resource.routeTemplate}</p>
        </div>
      </td>
      <td className="px-3 py-3">
        <Badge tone={statusTone(resource.status)}>{resource.status}</Badge>
      </td>
      <td className="px-3 py-3 text-slate-700">{resource.network}</td>
      <td className="px-3 py-3 text-slate-700">
        <span className="block">{formatPaymentAmount(resource.amount, resource.assetCode)}</span>
        <span className="block break-all text-xs text-slate-500">
          {shortHash(resource.assetIssuer)}
        </span>
      </td>
      <td className="px-3 py-3 text-slate-700">
        {new Intl.DateTimeFormat("en", {
          dateStyle: "medium",
          timeStyle: "short"
        }).format(new Date(resource.updatedAt))}
      </td>
      <td className="px-3 py-3">
        <div className="flex flex-wrap gap-2">
          <Link
            aria-label={`View ${resource.name}`}
            className="inline-flex min-h-9 items-center justify-center rounded-md border border-slate-300 bg-white px-2 text-slate-700 hover:bg-slate-50"
            href={`/resources/${resource.id}`}
            title="View resource"
          >
            <Eye aria-hidden="true" className="h-4 w-4" />
          </Link>
          {editable ? (
            <>
              <Link
                aria-label={`Duplicate ${resource.name}`}
                className="inline-flex min-h-9 items-center justify-center rounded-md border border-slate-300 bg-white px-2 text-slate-700 hover:bg-slate-50"
                href={duplicateHref}
                title="Duplicate resource"
              >
                <Copy aria-hidden="true" className="h-4 w-4" />
              </Link>
              <Link
                aria-label={`Edit ${resource.name}`}
                className="inline-flex min-h-9 items-center justify-center rounded-md border border-slate-300 bg-white px-2 text-slate-700 hover:bg-slate-50"
                href={`/seller/new-resource?resourceId=${resource.id}`}
                title="Edit resource"
              >
                <Pencil aria-hidden="true" className="h-4 w-4" />
              </Link>
            </>
          ) : null}
          {rollbackAllowed ? (
            <Button
              aria-label={`Rollback ${resource.name}`}
              className="min-h-9 px-2"
              disabled={pending}
              onClick={onRollback}
              title="Rollback resource version"
              type="button"
              variant="secondary"
            >
              <History aria-hidden="true" className="h-4 w-4" />
            </Button>
          ) : null}
          {editable &&
            (inactive ? (
              <Button
                aria-label={`Restore ${resource.name}`}
                className="min-h-9 px-2"
                disabled={pending || restoreBlocked}
                onClick={onRestore}
                title={
                  restoreBlocked
                    ? "The backend rejected restore eligibility for this resource"
                    : "Restore resource"
                }
                type="button"
                variant="secondary"
              >
                <RotateCcw aria-hidden="true" className="h-4 w-4" />
              </Button>
            ) : (
              <Button
                aria-label={`Disable ${resource.name}`}
                className="min-h-9 px-2"
                disabled={pending}
                onClick={onDisable}
                title="Disable resource"
                type="button"
                variant="danger"
              >
                <Ban aria-hidden="true" className="h-4 w-4" />
              </Button>
            ))}
        </div>
      </td>
    </tr>
  );
}

function impactStatusLabel(status: "none" | "affected" | "unknown") {
  if (status === "none") return "No impact";
  if (status === "affected") return "Affected";
  return "Unknown";
}

function impactStatusTone(status: "none" | "affected" | "unknown") {
  if (status === "none") return "success" as const;
  if (status === "affected") return "warning" as const;
  return "neutral" as const;
}

function statusTone(status: ResourceStatus) {
  if (status === "active") {
    return "success";
  }

  if (status === "draft") {
    return "warning";
  }

  return "neutral";
}
