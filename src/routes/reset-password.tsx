import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { HardHat, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const Route = createFileRoute("/reset-password")({
  ssr: false,
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Wachtwoord resetten — Werkplanning" },
      { name: "description", content: "Stel een nieuw wachtwoord in voor je account." },
      { property: "og:title", content: "Wachtwoord resetten — Werkplanning" },
      { property: "og:description", content: "Stel een nieuw wachtwoord in voor je account." },
    ],
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState("");

  const [linkError, setLinkError] = useState("");

  useEffect(() => {
    let active = true;

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === "PASSWORD_RECOVERY" || (event === "SIGNED_IN" && session)) setReady(true);
    });

    const handleLink = async () => {
      const url = new URL(window.location.href);
      const params = url.searchParams;
      const hashParams = new URLSearchParams(url.hash.replace(/^#/, ""));

      const errorDescription =
        params.get("error_description") ?? hashParams.get("error_description");
      if (errorDescription) {
        if (active) setLinkError(errorDescription);
        return;
      }

      const accessToken = hashParams.get("access_token");
      const refreshToken = hashParams.get("refresh_token");
      if (accessToken && refreshToken) {
        const { error } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        if (active) {
          if (error) setLinkError(error.message);
          else setReady(true);
        }
        return;
      }

      const tokenHash = params.get("token_hash") ?? hashParams.get("token_hash");
      if (tokenHash) {
        const { error } = await supabase.auth.verifyOtp({ type: "recovery", token_hash: tokenHash });
        if (active) {
          if (error) setLinkError(error.message);
          else setReady(true);
        }
        return;
      }

      const code = params.get("code");
      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (active) {
          if (error) setLinkError(error.message);
          else setReady(true);
        }
        return;
      }

      const { data } = await supabase.auth.getSession();
      if (active && data.session) setReady(true);
    };

    void handleLink();

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Wachtwoord aangepast. Je bent nu ingelogd.");
    void navigate({ to: "/planning", replace: true });
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/40 px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center gap-3 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <HardHat className="size-6" />
          </span>
          <h1 className="text-2xl font-normal">Werkplanning</h1>
        </div>

        <Card className="shadow-google">
          <CardHeader className="pb-2">
            <CardTitle className="text-lg font-medium">Nieuw wachtwoord</CardTitle>
            <CardDescription>
              {ready
                ? "Kies een nieuw wachtwoord voor je account."
                : linkError
                  ? `De link is verlopen of al gebruikt (${linkError}). Vraag op de inlogpagina een nieuwe reset-e-mail aan.`
                  : "Bezig met controleren van je link…"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={submit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="new-password">Nieuw wachtwoord</Label>
                <Input
                  id="new-password"
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={!ready}
                />
              </div>
              <Button type="submit" className="w-full" disabled={busy || !ready}>
                {busy && <Loader2 className="mr-2 size-4 animate-spin" />}
                Wachtwoord opslaan
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
