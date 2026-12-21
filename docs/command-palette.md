# Command palette

The command palette gives keyboard and screen-reader users a fast way to move between primary routes.

## Behavior

- Press `Ctrl+K` (or `Command+K` on macOS) to open it, or use the **Commands** button.
- Type to filter commands, use **Up** and **Down** to move, **Enter** to open a route, and **Escape** to close.
- Focus returns to the element that was focused before the palette opened.
- Shortcuts do not open the palette while focus is in an input, textarea, select, or editable content.

## Safety scope

Commands only navigate to primary routes. Payment authorization, settlement, and destructive seller actions are never exposed as commands. The command list lives in `src/services/command-palette.ts`, and the UI is `src/components/layout/command-palette.tsx`.
