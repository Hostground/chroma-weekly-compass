import { supabase } from "@/integrations/supabase/client";

const appId = import.meta.env['VITE_LOVABLE_CONNECTOR_FIREBASE_MESSAGING_APP_ID'] as string | undefined;
const vapidKey = import.meta.env['VITE_LOVABLE_CONNECTOR_FIREBASE_MESSAGING_VAPID_KEY'] as
  | string
  | undefined;

const firebaseConfig = {
  apiKey: import.meta.env['VITE_LOVABLE_CONNECTOR_FIREBASE_MESSAGING_WEB_API_KEY'] as
    | string
    | undefined,
  projectId: import.meta.env['VITE_LOVABLE_CONNECTOR_FIREBASE_MESSAGING_PROJECT_ID'] as
    | string
    | undefined,
  appId,
  messagingSenderId: appId?.split(":")[1] ?? "",
};

export type PushResult =
  | { status: "registered" }
  | { status: "not-configured" | "unsupported" | "open-in-new-tab" | "denied" | "failed" };

export function pushConfigured() {
  return Boolean(
    firebaseConfig.apiKey && firebaseConfig.projectId && appId && vapidKey && firebaseConfig.messagingSenderId,
  );
}

export function pushPermission(): NotificationPermission | "unsupported" {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission;
}

/** Vraagt toestemming, registreert het toestel en bewaart het token. Roep dit vanuit een klik. */
export async function enablePush(): Promise<PushResult> {
  if (!pushConfigured()) return { status: "not-configured" };

  const { isSupported, getMessaging, getToken } = await import("firebase/messaging");
  if (!("Notification" in window) || !(await isSupported())) return { status: "unsupported" };
  if (window.top !== window.self) return { status: "open-in-new-tab" };

  const permission =
    Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (permission !== "granted") return { status: "denied" };

  try {
    const query = new URLSearchParams({
      apiKey: firebaseConfig.apiKey!,
      projectId: firebaseConfig.projectId!,
      appId: appId!,
      messagingSenderId: firebaseConfig.messagingSenderId,
    }).toString();
    const registration = await navigator.serviceWorker.register(`/firebase-messaging-sw.js?${query}`);

    const { initializeApp, getApps, getApp } = await import("firebase/app");
    const app = getApps().length
      ? getApp()
      : initializeApp({
          apiKey: firebaseConfig.apiKey!,
          projectId: firebaseConfig.projectId!,
          appId: appId!,
          messagingSenderId: firebaseConfig.messagingSenderId,
        });
    const token = await getToken(getMessaging(app), { vapidKey: vapidKey!, serviceWorkerRegistration: registration });
    if (!token) return { status: "denied" };

    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return { status: "failed" };

    await supabase.from("push_subscriptions").upsert(
      {
        user_id: auth.user.id,
        token,
        user_agent: navigator.userAgent,
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: "token" },
    );
    return { status: "registered" };
  } catch {
    return { status: "failed" };
  }
}

export const pushStatusMessage: Record<PushResult["status"], string> = {
  registered: "Meldingen staan aan op dit toestel.",
  "not-configured": "De meldingsdienst is nog niet gekoppeld aan deze app.",
  unsupported: "Deze browser ondersteunt geen pushmeldingen.",
  "open-in-new-tab": "Open de app in een eigen tabblad om meldingen aan te zetten.",
  denied: "Meldingen zijn geblokkeerd. Zet ze aan in de instellingen van je browser.",
  failed: "Meldingen aanzetten is niet gelukt. Probeer het opnieuw.",
};
