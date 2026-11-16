import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { HardDrive, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LocationPicker } from "@/components/LocationPicker";
import { fetchTaskTemplates, type Profile, type Task } from "@/lib/tasks";
import { useSettings } from "@/lib/settings";

const UNASSIGNED = "none";

const TIME_OPTIONS: string[] = (() => {
  const opts: string[] = [];
  for (let h = 0; h < 24; h++) {
    for (let m = 0; m < 60; m += 15) {
      opts.push(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
    }
  }
  return opts;
})();

const DURATIONS: { label: string; minutes: number }[] = [
  { label: "30 min", minutes: 30 },
  { label: "1 u", minutes: 60 },
  { label: "2 u", minutes: 120 },
  { label: "4 u", minutes: 240 },
  { label: "8 u", minutes: 480 },
];

function toDateValue(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
}

function toTimeValue(d: Date): string {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function combine(date: string, time: string): Date {
  return new Date(`${date}T${time}:00`);
}

function addMinutes(date: string, time: string, minutes: number): { date: string; time: string } {
  const d = combine(date, time);
  d.setMinutes(d.getMinutes() + minutes);
  return { date: toDateValue(d), time: toTimeValue(d) };
}

export function TaskFormDialog({
  open,
  onOpenChange,
  task,
  profiles,
  defaultStart,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task?: Task | null;
  profiles: Profile[];
  defaultStart?: Date | undefined;
  onSaved: () => void;
}) {
  const { settings } = useSettings();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [rememberForReuse, setRememberForReuse] = useState(true);
  const [date, setDate] = useState("");
  const [startTime, setStartTime] = useState("09:00");
  const [endDate, setEndDate] = useState("");
  const [endTime, setEndTime] = useState("10:00");
  const [endManual, setEndManual] = useState(false);
  const [assignee, setAssignee] = useState<string>(UNASSIGNED);
  const [location, setLocation] = useState<{
    address: string | null;
    latitude: number | null;
    longitude: number | null;
  }>({ address: null, latitude: null, longitude: null });
  const [saving, setSaving] = useState(false);
  const [titleFocused, setTitleFocused] = useState(false);
  const [descriptionFromSuggestion, setDescriptionFromSuggestion] = useState("");

  const templatesQuery = useQuery({
    queryKey: ["task-templates"],
    queryFn: () => fetchTaskTemplates(),
    enabled: open && !task,
    staleTime: 60_000,
  });

  const suggestions = useMemo(() => {
    const all = templatesQuery.data ?? [];
    const query = title.trim().toLowerCase();
    const filtered = query
      ? all.filter((t) => t.title.toLowerCase().includes(query))
      : all;
    return filtered.filter((t) => t.title.trim().toLowerCase() !== query).slice(0, 6);
  }, [templatesQuery.data, title]);

  const showSuggestions = !task && titleFocused && suggestions.length > 0;

  const applySuggestion = (template: { title: string; description: string }) => {
    setTitle(template.title);
    if (!description.trim() || description === descriptionFromSuggestion) {
      setDescription(template.description);
      setDescriptionFromSuggestion(template.description);
    }
    setTitleFocused(false);
  };

  useEffect(() => {
    if (!open) return;
    if (task) {
      const start = new Date(task.starts_at);
      const end = new Date(task.ends_at);
      setTitle(task.title);
      setDescription(task.description);
      setRememberForReuse(task.remember_for_reuse);
      setDate(toDateValue(start));
      setStartTime(toTimeValue(start));
      setEndDate(toDateValue(end));
      setEndTime(toTimeValue(end));
      setEndManual(true);
      setAssignee(task.assignee_id ?? UNASSIGNED);
      setLocation({
        address: task.address,
        latitude: task.latitude,
        longitude: task.longitude,
      });
    } else {
      const start = defaultStart ? new Date(defaultStart) : new Date();
      if (!defaultStart) {
        start.setMinutes(0, 0, 0);
        start.setHours(start.getHours() + 1);
      }
      const end = new Date(start.getTime() + settings.default_task_duration_minutes * 60 * 1000);
      setTitle("");
      setDescription("");
      setRememberForReuse(true);
      setDate(toDateValue(start));
      setStartTime(toTimeValue(start));
      setEndDate(toDateValue(end));
      setEndTime(toTimeValue(end));
      setEndManual(false);
      setAssignee(UNASSIGNED);
      setLocation({ address: null, latitude: null, longitude: null });
    }
    setDescriptionFromSuggestion("");
    setTitleFocused(false);
  }, [open, task, defaultStart, settings.default_task_duration_minutes]);

  const handleStartChange = (newDate: string, newTime: string) => {
    setDate(newDate);
    setStartTime(newTime);
    if (!endManual) {
      const end = addMinutes(newDate, newTime, 60);
      setEndDate(end.date);
      setEndTime(end.time);
    }
  };

  const handleDuration = (minutes: number) => {
    const end = addMinutes(date, startTime, minutes);
    setEndDate(end.date);
    setEndTime(end.time);
    setEndManual(false);
  };

  const endsNextDay = endDate !== date;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const startsAt = combine(date, startTime);
    const endsAt = combine(endDate, endTime);
    if (endsAt <= startsAt) {
      toast.error("De eindtijd moet na de starttijd liggen.");
      return;
    }
    setSaving(true);
    const { data: userData } = await supabase.auth.getUser();
    const payload = {
      title,
      description,
      remember_for_reuse: rememberForReuse,
      starts_at: startsAt.toISOString(),
      ends_at: endsAt.toISOString(),
      assignee_id: assignee === UNASSIGNED ? null : assignee,
      address: location.address,
      latitude: location.latitude,
      longitude: location.longitude,
    };

    const { error } = task
      ? await supabase.from("tasks").update(payload).eq("id", task.id)
      : await supabase.from("tasks").insert({ ...payload, created_by: userData.user?.id ?? null });

    setSaving(false);
    if (error) {
      toast.error("Opslaan lukte niet.");
      return;
    }
    toast.success(task ? "Taak bijgewerkt." : "Taak ingepland.");
    onOpenChange(false);
    onSaved();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-medium">{task ? "Taak bewerken" : "Nieuwe taak"}</DialogTitle>
          <DialogDescription>Vul de gegevens in en kies een locatie op de kaart.</DialogDescription>
        </DialogHeader>

        <form onSubmit={save} className="space-y-4">
          <div className="relative space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="task-title">Titel</Label>
              <TooltipProvider delayDuration={250}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant={rememberForReuse ? "secondary" : "ghost"}
                      size="icon"
                      className="size-7"
                      aria-label={rememberForReuse ? "Titel en omschrijving onthouden" : "Titel en omschrijving niet onthouden"}
                      aria-pressed={rememberForReuse}
                      onClick={() => setRememberForReuse((current) => !current)}
                    >
                      <HardDrive className="size-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    {rememberForReuse
                      ? "Titel en omschrijving worden onthouden"
                      : "Titel en omschrijving worden niet onthouden"}
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </div>
            <Input
              id="task-title"
              required
              value={title}
              lang="nl"
              spellCheck
              autoCorrect="on"
              autoComplete="off"
              onFocus={() => setTitleFocused(true)}
              onBlur={() => window.setTimeout(() => setTitleFocused(false), 150)}
              onChange={(e) => setTitle(e.target.value)}
            />
            {showSuggestions && (
              <ul className="absolute z-10 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border bg-background shadow-google">
                {suggestions.map((s) => (
                  <li key={s.title}>
                    <button
                      type="button"
                      className="flex w-full flex-col items-start gap-0.5 px-3 py-2 text-left transition-colors hover:bg-secondary"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => applySuggestion(s)}
                    >
                      <span className="text-sm font-medium">{s.title}</span>
                      {s.description && (
                        <span className="line-clamp-1 text-xs text-muted-foreground">
                          {s.description}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="task-desc">Omschrijving</Label>
            <Textarea
              id="task-desc"
              rows={3}
              value={description}
              lang="nl"
              spellCheck
              autoCorrect="on"
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="task-date">Datum</Label>
            <Input
              id="task-date"
              type="date"
              required
              value={date}
              onChange={(e) => handleStartChange(e.target.value, startTime)}
            />
          </div>

          <div className="grid gap-4 grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="task-start">Starttijd</Label>
              <Select value={startTime} onValueChange={(v) => handleStartChange(date, v)}>
                <SelectTrigger id="task-start">
                  <SelectValue placeholder="Kies een tijd" />
                </SelectTrigger>
                <SelectContent className="max-h-64">
                  {TIME_OPTIONS.map((t) => (
                    <SelectItem key={t} value={t}>
                      {t}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="task-end">
                Eindtijd
                {endsNextDay && (
                  <span className="ml-1 text-xs font-normal text-muted-foreground">(+1 dag)</span>
                )}
              </Label>
              <Select
                value={endTime}
                onValueChange={(v) => {
                  setEndTime(v);
                  setEndManual(true);
                  // Als de gekozen eindtijd vóór de starttijd valt op dezelfde dag,
                  // schuif dan automatisch naar de volgende dag.
                  if (v <= startTime && endDate === date) {
                    setEndDate(addMinutes(date, "00:00", 24 * 60).date);
                  } else if (v > startTime && endDate !== date && endManual) {
                    setEndDate(date);
                  }
                }}
              >
                <SelectTrigger id="task-end">
                  <SelectValue placeholder="Kies een tijd" />
                </SelectTrigger>
                <SelectContent className="max-h-64">
                  {TIME_OPTIONS.map((t) => (
                    <SelectItem key={t} value={t}>
                      {t}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">Duur:</span>
            {DURATIONS.map((d) => (
              <Button
                key={d.minutes}
                type="button"
                variant="outline"
                size="sm"
                className="h-7 rounded-full px-3 text-xs"
                onClick={() => handleDuration(d.minutes)}
              >
                {d.label}
              </Button>
            ))}
          </div>

          <div className="space-y-2">
            <Label>Medewerker</Label>
            <Select value={assignee} onValueChange={setAssignee}>
              <SelectTrigger>
                <SelectValue placeholder="Kies een medewerker" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={UNASSIGNED}>Nog niet toegewezen</SelectItem>
                {profiles.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.full_name || p.email}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>Locatie</Label>
            <LocationPicker value={location} onChange={setLocation} height={220} />
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Annuleren
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="mr-2 size-4 animate-spin" />}
              Opslaan
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
