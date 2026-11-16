import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Bell, CalendarCheck, CheckCircle2, ListChecks } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import {
  clearNotifications,
  fetchNotifications,
  markAllRead,
  type AppNotification,
} from "@/lib/notifications";

function relative(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.round(diff / 60000);
  if (min < 1) return "net nu";
  if (min < 60) return `${min} min geleden`;
  const hours = Math.round(min / 60);
  if (hours < 24) return `${hours} u geleden`;
  const days = Math.round(hours / 24);
  if (days === 1) return "gisteren";
  return `${days} dagen geleden`;
}

function KindIcon({ kind }: { kind: string }) {
  if (kind === "task_confirmed") return <CheckCircle2 className="size-4 text-primary" />;
  if (kind === "todo_added") return <ListChecks className="size-4 text-primary" />;
  return <CalendarCheck className="size-4 text-primary" />;
}

export function NotificationBell() {
  const { user } = useAuth();
  const [items, setItems] = useState<AppNotification[]>([]);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      setItems(await fetchNotifications());
    } catch {
      // Stilzwijgend: meldingen zijn niet kritiek voor de pagina.
    }
  }, [user]);

  useEffect(() => {
    void load();
    if (!user) return;
    const channel = supabase
      .channel("notifications-bell")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "notifications", filter: `recipient_id=eq.${user.id}` },
        () => void load(),
      )
      .subscribe();
    const timer = window.setInterval(() => void load(), 60000);
    return () => {
      void supabase.removeChannel(channel);
      window.clearInterval(timer);
    };
  }, [user, load]);

  const unread = useMemo(() => items.filter((n) => !n.read_at).length, [items]);

  const onOpenChange = async (next: boolean) => {
    setOpen(next);
    if (next && user && unread > 0) {
      const stamp = new Date().toISOString();
      setItems((prev) => prev.map((n) => (n.read_at ? n : { ...n, read_at: stamp })));
      try {
        await markAllRead(user.id);
      } catch {
        void load();
      }
    }
  };

  if (!user) return null;

  return (
    <Popover open={open} onOpenChange={(v) => void onOpenChange(v)}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={unread > 0 ? `Notificaties, ${unread} ongelezen` : "Notificaties"}
        >
          <Bell className="size-5" />
          {unread > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[11px] font-semibold leading-5 text-destructive-foreground">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[22rem] p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <p className="text-sm font-medium">Notificaties</p>
          {items.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={async () => {
                setItems([]);
                try {
                  await clearNotifications(user.id);
                } catch {
                  void load();
                }
              }}
            >
              Wissen
            </Button>
          )}
        </div>
        {items.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">Er zijn nog geen notificaties.</p>
        ) : (
          <ScrollArea className="max-h-96">
            <ul className="divide-y">
              {items.map((n) => {
                const content = (
                  <div className="flex gap-3 px-4 py-3">
                    <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10">
                      <KindIcon kind={n.kind} />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium leading-snug">{n.title}</p>
                      {n.body && (
                        <p className="mt-0.5 text-sm text-muted-foreground leading-snug">{n.body}</p>
                      )}
                      <p className="mt-1 text-xs text-muted-foreground">{relative(n.created_at)}</p>
                    </div>
                  </div>
                );
                return (
                  <li key={n.id} className={n.read_at ? "" : "bg-primary/5"}>
                    {n.task_id ? (
                      <Link
                        to="/taak/$taskId"
                        params={{ taskId: n.task_id }}
                        onClick={() => setOpen(false)}
                        className="block hover:bg-accent"
                      >
                        {content}
                      </Link>
                    ) : (
                      content
                    )}
                  </li>
                );
              })}
            </ul>
          </ScrollArea>
        )}
      </PopoverContent>
    </Popover>
  );
}
