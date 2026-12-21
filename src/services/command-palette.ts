/**
 * Safe, read-only command palette entries. Only navigation is exposed, so a
 * command can never submit a payment or mutate seller resources.
 */

export type CommandPaletteItem = {
  description: string;
  href: string;
  id: string;
  keywords: string[];
  label: string;
};

export const COMMAND_PALETTE_SHORTCUT = "Ctrl+K";

export const COMMAND_PALETTE_COMMANDS: readonly CommandPaletteItem[] = [
  {
    id: "nav-dashboard",
    label: "Dashboard",
    description: "Open the dashboard overview",
    href: "/",
    keywords: ["home", "overview", "dashboard"]
  },
  {
    id: "nav-explore",
    label: "Explore",
    description: "Browse discoverable resources",
    href: "/explore",
    keywords: ["discover", "search", "catalog", "explore"]
  },
  {
    id: "nav-saved",
    label: "Saved",
    description: "Open saved resources",
    href: "/resources",
    keywords: ["bookmarks", "saved", "resources"]
  },
  {
    id: "nav-seller",
    label: "Seller",
    description: "Open the seller dashboard",
    href: "/seller",
    keywords: ["sell", "seller", "dashboard"]
  },
  {
    id: "nav-seller-resources",
    label: "Seller resources",
    description: "Manage seller resource listings",
    href: "/seller/resources",
    keywords: ["seller", "resources", "listings"]
  },
  {
    id: "nav-playground",
    label: "Playground",
    description: "Open the payment playground",
    href: "/playground",
    keywords: ["payment", "playground", "x402"]
  },
  {
    id: "nav-transactions",
    label: "Transactions",
    description: "Inspect payment activity and receipts",
    href: "/transactions",
    keywords: ["payments", "receipts", "transactions"]
  },
  {
    id: "nav-operators",
    label: "Operators",
    description: "Open the operator dashboard",
    href: "/operators",
    keywords: ["operator", "status", "ops", "operators"]
  },
  {
    id: "nav-operators-health",
    label: "Health",
    description: "Check operator service health",
    href: "/operators/health",
    keywords: ["health", "status", "operators"]
  },
  {
    id: "nav-operators-conformance",
    label: "Conformance",
    description: "Review conformance evidence",
    href: "/operators/conformance",
    keywords: ["conformance", "evidence", "operators"]
  },
  {
    id: "nav-docs",
    label: "Docs",
    description: "Read project documentation",
    href: "/docs",
    keywords: ["documentation", "help", "docs"]
  },
  {
    id: "nav-settings",
    label: "Settings",
    description: "Open application settings",
    href: "/settings",
    keywords: ["preferences", "settings", "config"]
  }
];

export function filterCommandPalette(query: string, commands = COMMAND_PALETTE_COMMANDS) {
  const normalized = query.trim().toLowerCase();

  if (normalized.length === 0) {
    return [...commands];
  }

  return commands.filter((command) =>
    [command.label, command.description, ...command.keywords].some((value) =>
      value.toLowerCase().includes(normalized)
    )
  );
}

/**
 * Shortcuts must not fire while the user types in form fields or editable
 * content.
 */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  if (target.isContentEditable) {
    return true;
  }

  const tagName = target.tagName.toLowerCase();
  if (tagName === "input" || tagName === "textarea" || tagName === "select") {
    return true;
  }

  return target.closest("[contenteditable='true'], [role='textbox']") !== null;
}
