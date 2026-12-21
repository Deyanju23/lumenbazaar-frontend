import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { COMMAND_PALETTE_COMMANDS } from "@/services/command-palette";

import { CommandPalette } from "./command-palette";

const router = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => router
}));

describe("CommandPalette", () => {
  beforeEach(() => {
    router.push.mockReset();
  });

  it("opens with the keyboard shortcut and navigates to a filtered route", async () => {
    const user = userEvent.setup();
    render(<CommandPalette />);

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });

    expect(await screen.findByRole("dialog", { name: "Command palette" })).toBeInTheDocument();
    const search = screen.getByRole("combobox", { name: "Search commands" });
    expect(search).toHaveFocus();

    await user.type(search, "transactions");
    expect(screen.getByRole("option", { name: /Transactions/ })).toBeInTheDocument();

    await user.keyboard("{Enter}");

    expect(router.push).toHaveBeenCalledWith("/transactions");
    expect(screen.queryByRole("dialog", { name: "Command palette" })).not.toBeInTheDocument();
  });

  it("supports arrow key navigation across results", async () => {
    const user = userEvent.setup();
    render(<CommandPalette />);

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const search = await screen.findByRole("combobox", { name: "Search commands" });

    await user.type(search, "operators");
    await user.keyboard("{ArrowDown}{Enter}");

    expect(router.push).toHaveBeenCalledWith("/operators/health");
  });

  it("does not open while typing in form fields", async () => {
    const user = userEvent.setup();
    render(
      <>
        <input aria-label="Notes" />
        <CommandPalette />
      </>
    );

    const input = screen.getByLabelText("Notes");
    await user.click(input);
    fireEvent.keyDown(input, { key: "k", ctrlKey: true });

    expect(screen.queryByRole("dialog", { name: "Command palette" })).not.toBeInTheDocument();

    await user.type(input, "k");
    expect(input).toHaveValue("k");
  });

  it("closes with Escape and restores focus to the previously focused element", async () => {
    const user = userEvent.setup();
    render(
      <>
        <button type="button">Before palette</button>
        <CommandPalette />
      </>
    );

    const previous = screen.getByRole("button", { name: "Before palette" });
    previous.focus();

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    await screen.findByRole("dialog", { name: "Command palette" });
    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(previous).toHaveFocus();
  });

  it("exposes only read-safe navigation commands", () => {
    expect(COMMAND_PALETTE_COMMANDS.length).toBeGreaterThan(0);
    for (const command of COMMAND_PALETTE_COMMANDS) {
      expect(command.href.startsWith("/")).toBe(true);
      expect(command.id).not.toMatch(/pay|settle|disable|delete|restore|mutat/i);
    }
  });
});
