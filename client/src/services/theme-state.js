import { useEffect, useState } from "react";

const KEY = "codenest-theme";
const CHANGE = "codenest-theme-change";
const SYSTEM_QUERY = "(prefers-color-scheme: light)";
export const readThemePreference = () => {
  const value = localStorage.getItem(KEY);
  return ["dark", "light", "system"].includes(value) ? value : "dark";
};
const systemTheme = () => (matchMedia(SYSTEM_QUERY).matches ? "light" : "dark");
export const resolveTheme = (preference, system = systemTheme()) =>
  preference === "system" ? system : preference;
export function readTheme() {
  return resolveTheme(readThemePreference());
}
function paint(preference, system) {
  const resolved = resolveTheme(preference, system);
  document.documentElement.dataset.cnTheme = resolved;
  document.documentElement.dataset.cnThemePreference = preference;
  document.documentElement.style.colorScheme = resolved;
}
if (typeof document !== "undefined") paint(readThemePreference(), systemTheme());
export function useTheme() {
  const [preference, setPreference] = useState(readThemePreference),
    [system, setSystem] = useState(systemTheme);
  const theme = resolveTheme(preference, system);
  useEffect(() => {
    const sync = (event) => setPreference(event.detail || readThemePreference());
    const media = matchMedia(SYSTEM_QUERY),
      update = () => setSystem(media.matches ? "light" : "dark");
    window.addEventListener(CHANGE, sync);
    media.addEventListener("change", update);
    return () => {
      window.removeEventListener(CHANGE, sync);
      media.removeEventListener("change", update);
    };
  }, []);
  useEffect(() => paint(preference, system), [preference, system]);
  const setTheme = (value) => {
    const next = typeof value === "function" ? value(preference) : value;
    if (!["dark", "light", "system"].includes(next)) return;
    localStorage.setItem(KEY, next);
    paint(next, systemTheme());
    setPreference(next);
    window.dispatchEvent(new CustomEvent(CHANGE, { detail: next }));
  };
  return [theme, setTheme, preference];
}
