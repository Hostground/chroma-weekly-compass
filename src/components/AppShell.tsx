import type { ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { CalendarDays, CalendarRange, LogOut, Settings, Users, HardHat } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NotificationBell } from "@/components/NotificationBell";
import { useAuth, roleLabel, canPlan } from "@/lib/auth";
import { useSettings } from "@/lib/settings";

export function AppShell({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const { role, fullName, user, signOut } = useAuth();
  const navigate = useNavigate();
  const { settings } = useSettings();

  const initials = (fullName || user?.email || "?")
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className="min-h-screen bg-muted/40">
      <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b bg-background px-4 md:px-6">
        <Link to="/planning" className="flex items-center gap-2">
          {settings.logo_url ? (
            <img
              src={settings.logo_url}
              alt={`Logo van ${settings.company_name}`}
              className="h-9 w-auto object-contain"
            />
          ) : (
            <span className="flex size-9 items-center justify-center rounded-full bg-primary text-primary-foreground">
              <HardHat className="size-5" />
            </span>
          )}
          <span className="hidden text-lg font-medium tracking-tight sm:inline">
            {settings.company_name}
          </span>
        </Link>

        <nav className="ml-4 hidden items-center gap-1 md:flex">
          <NavLink to="/planning" icon={<CalendarDays className="size-4" />} label="Planning" />
          <NavLink to="/kalender" icon={<CalendarRange className="size-4" />} label="Kalender" />
          {canPlan(role) && (
            <NavLink to="/team" icon={<Users className="size-4" />} label="Team" />
          )}
          {role === "admin" && (
            <NavLink to="/instellingen" icon={<Settings className="size-4" />} label="Instellingen" />
          )}
        </nav>

        <div className="ml-auto flex items-center gap-3">
          <NotificationBell />
          <div className="hidden text-right sm:block">
            <p className="text-sm leading-tight font-medium">{fullName || user?.email}</p>
            <p className="text-xs text-muted-foreground">{role ? roleLabel[role] : ""}</p>
          </div>
          <span className="flex size-9 items-center justify-center rounded-full bg-secondary text-sm font-medium text-secondary-foreground">
            {initials}
          </span>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Uitloggen"
            onClick={async () => {
              await signOut();
              void navigate({ to: "/auth" });
            }}
          >
            <LogOut className="size-4" />
          </Button>
        </div>
      </header>

      <nav className="flex gap-1 overflow-x-auto border-b bg-background px-4 py-2 md:hidden">
        <NavLink to="/planning" icon={<CalendarDays className="size-4" />} label="Planning" />
        <NavLink to="/kalender" icon={<CalendarRange className="size-4" />} label="Kalender" />
        {canPlan(role) && <NavLink to="/team" icon={<Users className="size-4" />} label="Team" />}
        {role === "admin" && (
          <NavLink to="/instellingen" icon={<Settings className="size-4" />} label="Instellingen" />
        )}
      </nav>

      <main className="mx-auto w-full max-w-6xl px-4 py-6 md:px-6 md:py-8">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-normal tracking-tight md:text-3xl">{title}</h1>
          <div className="flex items-center gap-2">{actions}</div>
        </div>
        {children}
      </main>
    </div>
  );
}

function NavLink({ to, icon, label }: { to: string; icon: ReactNode; label: string }) {
  return (
    <Link
      to={to}
      activeProps={{ className: "bg-secondary text-secondary-foreground" }}
      className="flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent"
    >
      {icon}
      {label}
    </Link>
  );
}
