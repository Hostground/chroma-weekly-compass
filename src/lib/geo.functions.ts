import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const GATEWAY_URL = "https://connector-gateway.lovable.dev/google_maps";

export type GeoResult = { address: string; latitude: number; longitude: number };

export const geocodeAddress = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => z.object({ address: z.string().min(3).max(200) }).parse(data))
  .handler(async ({ data }): Promise<{ results: GeoResult[]; error?: string }> => {
    const lovableKey = process.env["LOVABLE_API_KEY"];
    const mapsKey = process.env["GOOGLE_MAPS_API_KEY"];
    if (!lovableKey || !mapsKey) {
      return { results: [], error: "Kaartkoppeling ontbreekt." };
    }

    const response = await fetch(
      `${GATEWAY_URL}/maps/api/geocode/json?language=nl&address=${encodeURIComponent(data.address)}`,
      {
        headers: {
          Authorization: `Bearer ${lovableKey}`,
          "X-Connection-Api-Key": mapsKey,
        },
      },
    );

    if (response.status === 403) {
      const body = await response.text();
      console.error(`Geocoding denied [403]: ${body}`);
      return { results: [], error: "Adres zoeken is geweigerd door de kaartdienst." };
    }
    if (!response.ok) {
      const body = await response.text();
      console.error(`Geocoding failed [${response.status}]: ${body}`);
      return { results: [], error: "Adres zoeken lukte even niet." };
    }

    const payload = (await response.json()) as {
      results?: { formatted_address: string; geometry: { location: { lat: number; lng: number } } }[];
    };

    return {
      results: (payload.results ?? []).slice(0, 5).map((r) => ({
        address: r.formatted_address,
        latitude: r.geometry.location.lat,
        longitude: r.geometry.location.lng,
      })),
    };
  });
