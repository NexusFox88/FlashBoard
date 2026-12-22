import type { CSSProperties } from "react";
import { embedThemeSchema, type EmbedTheme } from "@flash_board/schema";

const fonts = {
  system: "system-ui, sans-serif",
  serif: "Georgia, serif",
  mono: "ui-monospace, monospace",
};
export function themeStyle(input?: EmbedTheme): CSSProperties | undefined {
  if (!input) return;
  const theme = embedThemeSchema.parse(input);
  const dark = theme.mode === "dark";
  const vars: Record<string, string> = {};
  if (dark)
    Object.assign(vars, {
      "--fb-bg": "#101825",
      "--fb-surface": "#192638",
      "--fb-text": "#eef4fa",
      "--fb-muted": "#bac7da",
      "--fb-border": "#42526a",
      "--fb-accent": "#88caff",
      "--fb-input": "#23364c",
      "--fb-highlight": "#293e58",
    });
  if (theme.foreground) vars["--fb-text"] = theme.foreground;
  if (theme.surface) vars["--fb-surface"] = theme.surface;
  if (theme.accent) vars["--fb-accent"] = theme.accent;
  if (theme.font) vars["--fb-font"] = fonts[theme.font];
  if (theme.spacing !== undefined) vars["--fb-space"] = theme.spacing + "px";
  if (theme.radius !== undefined) vars["--fb-radius"] = theme.radius + "px";
  const palette =
    theme.palette ??
    (dark
      ? [
          "#75bfff",
          "#58d9c9",
          "#ffc06e",
          "#dda1ff",
          "#ffa6bd",
          "#c4d4e4",
          "#cbe87c",
          "#fab688",
        ]
      : undefined);
  if (palette)
    for (let i = 0; i < 8; i++)
      vars["--fb-series-" + i] = palette[i % palette.length];
  return { ...vars, colorScheme: theme.mode };
}
