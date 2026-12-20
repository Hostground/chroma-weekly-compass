// Quick view has no encrypted store; it keeps the session in the browser.
const KEY = "werkplanning.session";

export const canPersistSession = true;

export async function loadStored(): Promise<string | null> {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export async function saveStored(value: string | null): Promise<void> {
  try {
    if (value === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, value);
  } catch {
    // The session then lasts until the page closes.
  }
}
