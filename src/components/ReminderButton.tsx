import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { BellRing, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { sendTaskReminder } from "@/lib/reminders.functions";
import { fetchLastReminder } from "@/lib/tasks";

type Channel = "email" | "push" | "both";

const channelLabel: Record<Channel, string> = {
  email: "e-mail",
  push: "pushmelding",
  both: "e-mail + push",
};

export function ReminderButton({
  taskId,
  size = "default",
  showLast = true,
}: {
  taskId: string;
  size?: "default" | "sm";
  showLast?: boolean;
}) {
  const send = useServerFn(sendTaskReminder);
  const [busy, setBusy] = useState(false);
  const lastQuery = useQuery({
    queryKey: ["last-reminder", taskId],
    queryFn: () => fetchLastReminder(taskId),
    enabled: showLast,
  });

  const run = async (channel: Channel) => {
    setBusy(true);
    try {
      const result = await send({ data: { taskId, channel } });
      if (result.emailOk || result.pushOk) {
        toast.success(`Herinnering verstuurd via ${result.emailOk && result.pushOk ? "e-mail + push" : result.emailOk ? "e-mail" : "pushmelding"}.${result.note ? ` ${result.note}` : ""}`);
      } else {
        toast.error(result.note || "Herinnering versturen is niet gelukt.");
      }
      void lastQuery.refetch();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Herinnering versturen is niet gelukt.");
    } finally {
      setBusy(false);
    }
  };

  const last = lastQuery.data;

  return (
    <div className="space-y-1">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size={size} disabled={busy}>
            {busy ? (
              <Loader2 className="mr-2 size-4 animate-spin" />
            ) : (
              <BellRing className="mr-2 size-4" />
            )}
            Herinnering sturen
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onSelect={() => void run("email")}>Via e-mail</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void run("push")}>Via pushmelding</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void run("both")}>Allebei</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {showLast && (
        <p className="text-xs text-muted-foreground">
          {last
            ? `Laatste herinnering: ${new Intl.DateTimeFormat("nl-NL", {
                day: "numeric",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              }).format(new Date(last.created_at))} (${channelLabel[last.channel as Channel] ?? last.channel})`
            : "Nog geen herinnering verstuurd."}
        </p>
      )}
    </div>
  );
}
