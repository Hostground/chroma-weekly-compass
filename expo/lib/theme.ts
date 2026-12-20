import { DarkTheme, DefaultTheme, type Theme } from "expo-router";
import { colorScheme, useColorScheme } from "nativewind";
import { type ColorValue, DynamicColorIOS, Platform, StyleSheet } from "react-native";

export { innerRadius, radius } from "./radius";

// Spacing steps in pt; the same names as the Tailwind spacing tokens.
export const space = { inline: 4, stack: 8, item: 12, inset: 16, margin: 20, group: 32, pause: 48, hero: 96 } as const;

// One device pixel: the width of every separator line (`border-hairline`, `h-hairline` in classes).
export const hairline = StyleSheet.hairlineWidth;

// Hex mirror of the RGB channels in global.css — change a token in both places.
export const palette = {
  light: {
    background: "#f6f7f6",
    foreground: "#1f2422",
    card: "#ffffff",
    cardForeground: "#1f2422",
    primary: "#1f7a3f",
    primaryForeground: "#ffffff",
    secondary: "#e3f1e7",
    secondaryForeground: "#1c5c31",
    muted: "#eceeed",
    mutedForeground: "#5d6461",
    destructive: "#c9302c",
    destructiveForeground: "#ffffff",
    border: "#e3e6e4",
    input: "#eceeed",
  },
  dark: {
    background: "#0e110f",
    foreground: "#f2f5f3",
    card: "#181c19",
    cardForeground: "#f2f5f3",
    primary: "#62c784",
    primaryForeground: "#06210f",
    secondary: "#1c2a21",
    secondaryForeground: "#bfe6cb",
    muted: "#232825",
    mutedForeground: "#a3aba6",
    destructive: "#ff6b61",
    destructiveForeground: "#2a0503",
    border: "#2c322e",
    input: "#232825",
  },
} as const;

export type ColorScheme = keyof typeof palette;
export type ThemeColors = (typeof palette)[ColorScheme];

// NativeWind's store is what `dark:` utilities read, so hook colors and utilities cannot disagree.
export function useAppColorScheme(): ColorScheme {
  return useColorScheme().colorScheme === "dark" ? "dark" : "light";
}

export function useThemeColors(): ThemeColors {
  return palette[useAppColorScheme()];
}

/**
 * A color with a light and a dark value, for style props on every platform (`DynamicColorIOS` throws on Android).
 *
 * iOS swaps it natively when the appearance changes. Android and web return the value for the scheme at the time
 * of the call, so call it while rendering a component that re-renders on a scheme change (one using `useThemeColors`).
 */
export function dynamicColor(light: string, dark: string): ColorValue {
  if (Platform.OS === "ios") return DynamicColorIOS({ light, dark });
  return colorScheme.get() === "dark" ? dark : light;
}

function navigationTheme(scheme: ColorScheme, base: Theme): Theme {
  const colors = palette[scheme];
  return {
    ...base,
    colors: {
      primary: colors.primary,
      background: colors.background,
      card: colors.card,
      text: colors.foreground,
      border: colors.border,
      notification: colors.destructive,
    },
  };
}

export const navigationThemes: Record<ColorScheme, Theme> = {
  light: navigationTheme("light", DefaultTheme),
  dark: navigationTheme("dark", DarkTheme),
};
