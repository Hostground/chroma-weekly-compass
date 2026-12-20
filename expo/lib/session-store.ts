import { requireOptionalNativeModule } from "expo";
import type * as SecureStoreModule from "expo-secure-store";

// The sign-in key is kept in the phone's encrypted store; without that module the session lasts until the app closes.
const SecureStore: typeof SecureStoreModule | null = requireOptionalNativeModule("ExpoSecureStore")
  ? require("expo-secure-store")
  : null;

const KEY = "werkplanning.session";

export const canPersistSession = SecureStore !== null;

export async function loadStored(): Promise<string | null> {
  if (!SecureStore) return null;
  try {
    return await SecureStore.getItemAsync(KEY);
  } catch {
    return null;
  }
}

export async function saveStored(value: string | null): Promise<void> {
  if (!SecureStore) return;
  try {
    if (value === null) await SecureStore.deleteItemAsync(KEY);
    else await SecureStore.setItemAsync(KEY, value);
  } catch {
    // The session then lasts until the app closes.
  }
}
