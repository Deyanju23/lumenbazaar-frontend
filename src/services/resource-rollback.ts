import { isDemoMode, type RuntimeEnvironment } from "@/config/runtime";
import { demoResources } from "@/fixtures/lumenbazaar";
import type { Resource } from "@/services/api/schemas";
import { currentRuntimeMode } from "@/services/runtime-mode";

export type ResourceRollbackErrorCode =
  | "BACKEND_UNAVAILABLE"
  | "CONFIRMATION_REQUIRED"
  | "NOT_OWNER"
  | "RESOURCE_NOT_FOUND"
  | "TARGET_NOT_ELIGIBLE"
  | "TARGET_VERSION_REQUIRED"
  | "UNSUPPORTED_CAPABILITY"
  | "VERSION_CONFLICT";

export class ResourceRollbackError extends Error {
  readonly code: ResourceRollbackErrorCode;
  readonly currentResource: Resource | undefined;
  readonly retryable: boolean;

  constructor({
    code,
    currentResource,
    message,
    retryable = false
  }: {
    code: ResourceRollbackErrorCode;
    currentResource?: Resource;
    message: string;
    retryable?: boolean;
  }) {
    super(message);
    this.name = "ResourceRollbackError";
    this.code = code;
    this.currentResource = currentResource;
    this.retryable = retryable;
  }
}

export type ResourceVersion = {
  createdAt: string;
  eligible: boolean;
  isCurrent: boolean;
  label: string;
  resource: Resource;
  version: string;
};

export type ResourceVersionDiffField = {
  after: string;
  before: string;
  changed: boolean;
  field: string;
  label: string;
};

export type ResourceVersionRollbackRequest = {
  expectedUpdatedAt: string;
  reason?: string;
  resourceId: string;
  sellerId?: string;
  targetVersion: string;
};

export type ResourceRollbackPort = {
  rollbackResource(request: ResourceVersionRollbackRequest): Promise<Resource>;
};

export type RollbackResourceInput = {
  confirmation: boolean;
  mode?: RuntimeEnvironment;
  port?: ResourceRollbackPort;
  reason?: string;
  resource: Resource;
  sellerId?: string;
  targetVersion: string;
};

export type ResourceRollbackOutcome = {
  resource: Resource;
  source: "api" | "demo";
  targetVersion: string;
};

const VERSION_HISTORY_LIMIT = 10;

const demoCurrent = new Map<string, Resource>();
const demoHistory = new Map<string, Resource[]>();

function copyResource(resource: Resource): Resource {
  return JSON.parse(JSON.stringify(resource)) as Resource;
}

function previousVersion(resource: Resource, stepsBack: number): Resource {
  const baseTime = Date.parse(resource.updatedAt);
  const updatedAt = new Date(
    (Number.isFinite(baseTime) ? baseTime : Date.now()) - stepsBack * 24 * 60 * 60 * 1000
  ).toISOString();
  const numericAmount = Number(resource.amount);
  const amount =
    Number.isFinite(numericAmount) && numericAmount > 0.01
      ? (numericAmount - 0.01 * stepsBack).toFixed(7)
      : resource.amount;

  return {
    ...resource,
    amount,
    description: `${resource.description} Previous revision ${stepsBack}.`,
    name: stepsBack === 1 ? `${resource.name} (previous)` : `${resource.name} (older)`,
    updatedAt
  };
}

function ensureDemoRollbackState() {
  if (demoHistory.size > 0 || demoCurrent.size > 0) return;

  for (const resource of demoResources) {
    const history = [previousVersion(resource, 1), previousVersion(resource, 2)].slice(
      0,
      VERSION_HISTORY_LIMIT
    );
    demoHistory.set(resource.id, history);
  }
}

function currentDemoResource(resourceId: string): Resource | undefined {
  ensureDemoRollbackState();
  return demoCurrent.get(resourceId) ?? demoResources.find((item) => item.id === resourceId);
}

function historyForResource(resourceId: string): Resource[] {
  ensureDemoRollbackState();
  return demoHistory.get(resourceId) ?? [];
}

export function isOwnedResource(resource: Resource, sellerId: string) {
  return sellerId.trim().length > 0 && resource.sellerId === sellerId;
}

/** Allows the seller catalog to show the result of a demo rollback. */
export function getRollbackDemoResource(resourceId: string): Resource | undefined {
  ensureDemoRollbackState();
  return demoCurrent.get(resourceId);
}

export function resetDemoResourceRollbackStore() {
  demoCurrent.clear();
  demoHistory.clear();
}

/**
 * Lists the current version and eligible historical versions. Only owned
 * resources can be read, and the current version is never eligible to roll
 * back to itself.
 */
export function listResourceVersions(
  resource: Resource,
  sellerId: string = resource.sellerId,
  mode: RuntimeEnvironment = currentRuntimeMode()
): ResourceVersion[] {
  if (!isOwnedResource(resource, sellerId)) {
    throw new ResourceRollbackError({
      code: "NOT_OWNER",
      message: "Only the seller who owns this resource can view or roll back its versions."
    });
  }

  if (!isDemoMode(mode)) {
    return [
      {
        createdAt: resource.updatedAt,
        eligible: false,
        isCurrent: true,
        label: `Current · ${resource.updatedAt}`,
        resource: copyResource(resource),
        version: resource.updatedAt
      }
    ];
  }

  const current = currentDemoResource(resource.id) ?? resource;
  const history = historyForResource(resource.id);
  const eligible = history.filter((entry) => entry.updatedAt !== current.updatedAt);

  return [
    {
      createdAt: current.updatedAt,
      eligible: false,
      isCurrent: true,
      label: `Current · ${current.updatedAt}`,
      resource: copyResource(current),
      version: current.updatedAt
    },
    ...eligible.map((entry, index) => ({
      createdAt: entry.updatedAt,
      eligible: true,
      isCurrent: false,
      label: `Version ${eligible.length - index} · ${entry.updatedAt}`,
      resource: copyResource(entry),
      version: entry.updatedAt
    }))
  ];
}

export function loadResourceRollbackVersions(
  resource: Resource,
  sellerId?: string,
  mode?: RuntimeEnvironment
) {
  return listResourceVersions(resource, sellerId, mode);
}

const DIFF_FIELDS: Array<{ field: keyof Resource; label: string }> = [
  { field: "name", label: "Name" },
  { field: "description", label: "Description" },
  { field: "type", label: "Type" },
  { field: "url", label: "Endpoint URL" },
  { field: "routeTemplate", label: "Route template" },
  { field: "network", label: "Network" },
  { field: "assetCode", label: "Asset code" },
  { field: "assetIssuer", label: "Asset issuer" },
  { field: "amount", label: "Amount" },
  { field: "payTo", label: "Recipient" },
  { field: "status", label: "Status" },
  { field: "inputSchema", label: "Input schema" },
  { field: "outputSchema", label: "Output schema" },
  { field: "extensions", label: "Extensions" }
];

function formatFieldValue(value: unknown) {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  return JSON.stringify(value, null, 2);
}

export function diffResourceVersions(
  current: Resource,
  target: Resource
): ResourceVersionDiffField[] {
  return DIFF_FIELDS.map(({ field, label }) => {
    const before = formatFieldValue(current[field]);
    const after = formatFieldValue(target[field]);
    return { after, before, changed: before !== after, field, label };
  });
}

export function createResourceRollbackPort(mode: RuntimeEnvironment): ResourceRollbackPort {
  return isDemoMode(mode) ? demoResourceRollbackPort : unsupportedResourceRollbackPort;
}

export const unsupportedResourceRollbackPort: ResourceRollbackPort = {
  rollbackResource: async () =>
    Promise.reject(
      new ResourceRollbackError({
        code: "UNSUPPORTED_CAPABILITY",
        message:
          "The configured backend does not expose a resource rollback endpoint yet. No version was changed."
      })
    )
};

export const demoResourceRollbackPort: ResourceRollbackPort = {
  async rollbackResource({ expectedUpdatedAt, resourceId, targetVersion }) {
    const current = currentDemoResource(resourceId);
    if (current === undefined) {
      throw new ResourceRollbackError({
        code: "RESOURCE_NOT_FOUND",
        message: "The demo resource no longer exists."
      });
    }
    if (current.updatedAt !== expectedUpdatedAt) {
      throw new ResourceRollbackError({
        code: "VERSION_CONFLICT",
        currentResource: copyResource(current),
        message: "This resource changed since the list was loaded. Refresh before retrying.",
        retryable: true
      });
    }

    const history = historyForResource(resourceId);
    const target = history.find((entry) => entry.updatedAt === targetVersion);
    if (target === undefined) {
      throw new ResourceRollbackError({
        code: "TARGET_NOT_ELIGIBLE",
        message: "The selected target version is not eligible for rollback."
      });
    }

    const rolledBack: Resource = {
      ...copyResource(target),
      id: current.id,
      sellerId: current.sellerId,
      updatedAt: new Date(Date.parse(current.updatedAt) + 1_000).toISOString()
    };
    const nextHistory = [
      copyResource(current),
      ...history.filter((entry) => entry.updatedAt !== targetVersion)
    ].slice(0, VERSION_HISTORY_LIMIT);

    demoCurrent.set(resourceId, rolledBack);
    demoHistory.set(resourceId, nextHistory);

    return copyResource(rolledBack);
  }
};

export async function rollbackResource(
  input: RollbackResourceInput
): Promise<ResourceRollbackOutcome> {
  const mode = input.mode ?? currentRuntimeMode();

  if (input.sellerId !== undefined && !isOwnedResource(input.resource, input.sellerId)) {
    throw new ResourceRollbackError({
      code: "NOT_OWNER",
      message: "Only the seller who owns this resource can roll it back."
    });
  }

  if (input.confirmation !== true) {
    throw new ResourceRollbackError({
      code: "CONFIRMATION_REQUIRED",
      message: "Confirm the exact target version before rolling back."
    });
  }

  const targetVersion = input.targetVersion.trim();
  if (targetVersion === "") {
    throw new ResourceRollbackError({
      code: "TARGET_VERSION_REQUIRED",
      message: "Select an eligible target version before rolling back."
    });
  }

  if (!isDemoMode(mode) && input.port === undefined) {
    throw new ResourceRollbackError({
      code: "UNSUPPORTED_CAPABILITY",
      message:
        "The configured backend does not expose a resource rollback endpoint yet. No version was changed."
    });
  }

  const versions = listResourceVersions(input.resource, input.resource.sellerId, mode);
  const current = versions.find((entry) => entry.isCurrent);
  if (current === undefined) {
    throw new ResourceRollbackError({
      code: "RESOURCE_NOT_FOUND",
      message: "The current resource version is unavailable."
    });
  }

  if (
    input.resource.updatedAt.trim().length === 0 ||
    current.version !== input.resource.updatedAt
  ) {
    throw new ResourceRollbackError({
      code: "VERSION_CONFLICT",
      currentResource: current.resource,
      message: "This resource changed since the list was loaded. Refresh before retrying.",
      retryable: true
    });
  }

  const target = versions.find(
    (entry) => entry.version === targetVersion && !entry.isCurrent && entry.eligible
  );
  if (target === undefined) {
    throw new ResourceRollbackError({
      code: "TARGET_NOT_ELIGIBLE",
      message: "The selected target version is not eligible for rollback."
    });
  }

  const port = input.port ?? createResourceRollbackPort(mode);

  try {
    const resource = await port.rollbackResource({
      expectedUpdatedAt: current.version,
      reason: input.reason?.trim() || undefined,
      resourceId: input.resource.id,
      sellerId: input.resource.sellerId,
      targetVersion
    });

    return {
      resource,
      source: isDemoMode(mode) ? "demo" : "api",
      targetVersion
    };
  } catch (error) {
    if (error instanceof ResourceRollbackError) throw error;
    throw new ResourceRollbackError({
      code: "BACKEND_UNAVAILABLE",
      message:
        error instanceof Error
          ? error.message
          : "The rollback could not be confirmed by the backend.",
      retryable: true
    });
  }
}
