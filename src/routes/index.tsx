import { useEffect } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/")({
  ssr: false,
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Werkplanning — planning, foto's en locaties" },
      {
        name: "description",
        content:
          "Plan werk in, wijs taken toe aan medewerkers, voeg foto's toe en zet de locatie op de kaart.",
      },
      { property: "og:title", content: "Werkplanning — planning, foto's en locaties" },
      {
        property: "og:description",
        content: "Plan werk in, wijs taken toe, voeg foto's toe en zet de locatie op de kaart.",
      },
    ],
  }),
  component: Index,
});

function Index() {
  const { session, loading } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (loading) return;
    void navigate({ to: session ? "/planning" : "/auth", replace: true });
  }, [loading, session, navigate]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/40">
      <Loader2 className="size-6 animate-spin text-primary" />
    </div>
  );
}
