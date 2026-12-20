import { beforeEach, describe, expect, it } from "vitest";

import { demoResources } from "@/fixtures/lumenbazaar";
import {
  demoResourceRollbackPort,
  diffResourceVersions,
  listResourceVersions,
  resetDemoResourceRollbackStore,
  ResourceRollbackError,
  rollbackResource,
  unsupportedResourceRollbackPort
} from "./resource-rollback";

const resource = demoResources[0]!;

describe("resource version rollback", () => {
  beforeEach(() => {
    resetDemoResourceRollbackStore();
  });

  it("lists only owned resources and marks eligible historical versions", () => {
    const versions = listResourceVersions(resource, resource.sellerId, "demo");
    expect(versions[0]?.isCurrent).toBe(true);
    expect(versions[0]?.eligible).toBe(false);
    expect(versions.slice(1).every((version) => version.eligible)).toBe(true);

    expect(() => listResourceVersions(resource, "seller_other", "demo")).toThrowError(
      ResourceRollbackError
    );
  });

  it("shows field-level differences against the current version", () => {
    const target = listResourceVersions(resource, resource.sellerId, "demo").find(
      (version) => version.eligible
    )!;
    const changes = diffResourceVersions(resource, target.resource).filter(
      (change) => change.changed
    );

    expect(changes.map((change) => change.field)).toEqual(
      expect.arrayContaining(["name", "amount", "description"])
    );
  });

  it("requires confirmation of the exact target version", async () => {
    const target = listResourceVersions(resource, resource.sellerId, "demo").find(
      (version) => version.eligible
    )!;

    await expect(
      rollbackResource({
        confirmation: false,
        mode: "demo",
        resource,
        sellerId: resource.sellerId,
        targetVersion: target.version
      })
    ).rejects.toMatchObject({ code: "CONFIRMATION_REQUIRED" });

    await expect(
      rollbackResource({
        confirmation: true,
        mode: "demo",
        resource,
        sellerId: resource.sellerId,
        targetVersion: resource.updatedAt
      })
    ).rejects.toMatchObject({ code: "TARGET_NOT_ELIGIBLE" });
  });

  it("applies a confirmed rollback and preserves prior versions", async () => {
    const target = listResourceVersions(resource, resource.sellerId, "demo").find(
      (version) => version.eligible
    )!;

    const outcome = await rollbackResource({
      confirmation: true,
      mode: "demo",
      resource,
      sellerId: resource.sellerId,
      targetVersion: target.version
    });

    expect(outcome.source).toBe("demo");
    expect(outcome.resource.amount).toBe(target.resource.amount);
    expect(outcome.resource.updatedAt).not.toBe(resource.updatedAt);

    const after = listResourceVersions(outcome.resource, resource.sellerId, "demo");
    expect(after.some((version) => version.version === resource.updatedAt)).toBe(true);
  });

  it("fails closed on stale versions and backend rejections without changing state", async () => {
    const target = listResourceVersions(resource, resource.sellerId, "demo").find(
      (version) => version.eligible
    )!;
    const stale = { ...resource, updatedAt: "2020-01-01T00:00:00.000Z" };

    await expect(
      rollbackResource({
        confirmation: true,
        mode: "demo",
        resource: stale,
        sellerId: resource.sellerId,
        targetVersion: target.version
      })
    ).rejects.toMatchObject({ code: "VERSION_CONFLICT" });

    await expect(
      rollbackResource({
        confirmation: true,
        mode: "testnet",
        resource,
        sellerId: resource.sellerId,
        targetVersion: target.version
      })
    ).rejects.toMatchObject({ code: "UNSUPPORTED_CAPABILITY" });
    expect(unsupportedResourceRollbackPort).toBeDefined();

    const stillCurrent = listResourceVersions(resource, resource.sellerId, "demo")[0];
    expect(stillCurrent?.version).toBe(resource.updatedAt);
  });

  it("reports a conflict from a stale backend response", async () => {
    const target = listResourceVersions(resource, resource.sellerId, "demo").find(
      (version) => version.eligible
    )!;

    await expect(
      rollbackResource({
        confirmation: true,
        mode: "demo",
        port: {
          rollbackResource: async () =>
            demoResourceRollbackPort.rollbackResource({
              expectedUpdatedAt: "stale-version",
              resourceId: resource.id,
              targetVersion: target.version
            })
        },
        resource,
        sellerId: resource.sellerId,
        targetVersion: target.version
      })
    ).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
  });
});
