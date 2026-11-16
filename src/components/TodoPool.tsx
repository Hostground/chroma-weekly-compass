import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ListChecks, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { canPlan, useAuth } from "@/lib/auth";
import { fetchProfiles } from "@/lib/tasks";
import { addTodos, deleteTodo, fetchTodos, setTodoDone } from "@/lib/todos";

const TEAM = "__team__";

export function TodoPool({ embedded = false }: { embedded?: boolean } = {}) {
  const { role, user } = useAuth();
  const planner = canPlan(role);
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [assignee, setAssignee] = useState<string>(TEAM);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState("");

  const todosQuery = useQuery({ queryKey: ["todos"], queryFn: fetchTodos });
  const profilesQuery = useQuery({ queryKey: ["profiles"], queryFn: fetchProfiles });

  const nameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of profilesQuery.data ?? []) map.set(p.id, p.full_name || p.email || "Onbekend");
    return map;
  }, [profilesQuery.data]);

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ["todos"] });

  const addMutation = useMutation({
    mutationFn: (titles: string[]) =>
      addTodos(titles, assignee === TEAM ? null : assignee, user?.id ?? ""),
    onSuccess: (_d, titles) => {
      invalidate();
      toast.success(titles.length > 1 ? `${titles.length} taken toegevoegd` : "Taak toegevoegd");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, done }: { id: string; done: boolean }) =>
      setTodoDone(id, done, user?.id ?? ""),
    onSuccess: invalidate,
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteTodo,
    onSuccess: invalidate,
    onError: (e: Error) => toast.error(e.message),
  });

  const submitSingle = () => {
    const value = title.trim();
    if (!value) return;
    setTitle("");
    addMutation.mutate([value]);
  };

  const submitBulk = () => {
    const titles = bulkText.split("\n").map((l) => l.trim()).filter(Boolean);
    if (titles.length === 0) return;
    setBulkText("");
    setBulkOpen(false);
    addMutation.mutate(titles);
  };

  const open = (todosQuery.data ?? []).filter((t) => !t.is_done);
  const done = (todosQuery.data ?? []).filter((t) => t.is_done);

  return (
    <Card className={embedded ? "bg-background" : "mb-6"}>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <ListChecks className="size-4 text-primary" />
          {embedded ? "Extra losse taken" : "Losse taken"}
          {open.length > 0 && <Badge variant="secondary">{open.length}</Badge>}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {planner && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={title}
                lang="nl"
                spellCheck
                autoCorrect="on"
                placeholder="Korte taak typen en op Enter drukken…"
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    submitSingle();
                  }
                }}
                className="h-11 min-w-[12rem] flex-1"
              />
              <Button size="icon" className="h-11 w-11" aria-label="Taak toevoegen" onClick={submitSingle}>
                <Plus className="size-5" />
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Select value={assignee} onValueChange={setAssignee}>
                <SelectTrigger className="h-10 w-full sm:w-56">
                  <SelectValue placeholder="Hele team" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={TEAM}>Hele team</SelectItem>
                  {(profilesQuery.data ?? []).map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.full_name || p.email || "Onbekend"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button variant="outline" className="h-10" onClick={() => setBulkOpen((v) => !v)}>
                Lijst plakken
              </Button>
            </div>
            {bulkOpen && (
              <div className="space-y-2">
                <Textarea
                  value={bulkText}
                  lang="nl"
                  spellCheck
                  rows={5}
                  placeholder={"Eén taak per regel\nBijvoorbeeld:\nLamp vervangen gang\nFilter reinigen"}
                  onChange={(e) => setBulkText(e.target.value)}
                />
                <Button onClick={submitBulk}>Alles toevoegen</Button>
              </div>
            )}
          </div>
        )}

        {open.length === 0 ? (
          <p className="rounded-xl border border-dashed px-4 py-5 text-sm text-muted-foreground">
            Geen openstaande losse taken.
          </p>
        ) : (
          <ul className="divide-y rounded-xl border">
            {open.map((todo) => (
              <li key={todo.id} className="flex items-center gap-3 px-3 py-3">
                <Checkbox
                  className="size-6"
                  checked={false}
                  aria-label={`${todo.title} afvinken`}
                  onCheckedChange={() => toggleMutation.mutate({ id: todo.id, done: true })}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{todo.title}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {todo.assigned_to ? (nameById.get(todo.assigned_to) ?? "Medewerker") : "Hele team"}
                  </p>
                </div>
                {planner && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Verwijderen"
                    onClick={() => deleteMutation.mutate(todo.id)}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}

        {done.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Afgerond
            </p>
            <ul className="divide-y rounded-xl border">
              {done.slice(0, 20).map((todo) => (
                <li key={todo.id} className="flex items-center gap-3 px-3 py-2">
                  <Checkbox
                    className="size-6"
                    checked
                    aria-label={`${todo.title} weer openzetten`}
                    onCheckedChange={() => toggleMutation.mutate({ id: todo.id, done: false })}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-muted-foreground line-through">{todo.title}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {todo.completed_by ? (nameById.get(todo.completed_by) ?? "Medewerker") : ""}
                      {todo.completed_at
                        ? ` · ${new Date(todo.completed_at).toLocaleString("nl-NL", {
                            day: "2-digit",
                            month: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}`
                        : ""}
                    </p>
                  </div>
                  {planner && (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Verwijderen"
                      onClick={() => deleteMutation.mutate(todo.id)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
