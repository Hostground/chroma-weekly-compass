import { useEffect, useState } from "react";
import { Bell, BellOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { enablePush, pushConfigured, pushPermission, pushStatusMessage } from "@/lib/push";

export function EnablePushButton() {
  const [busy, setBusy] = useState(false);
  const [granted, setGranted] = useState(false);
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    setAvailable(pushConfigured());
    setGranted(pushPermission() === "granted");
  }, []);

  if (!available || granted) return null;

  const run = async () => {
    setBusy(true);
    const result = await enablePush();
    setBusy(false);
    if (result.status === "registered") {
      setGranted(true);
      toast.success(pushStatusMessage.registered);
      return;
    }
    toast.error(pushStatusMessage[result.status]);
  };

  return (
    <Button variant="outline" disabled={busy} onClick={() => void run()}>
      {busy ? <BellOff className="mr-2 size-4" /> : <Bell className="mr-2 size-4" />}
      Meldingen aanzetten
    </Button>
  );
}
