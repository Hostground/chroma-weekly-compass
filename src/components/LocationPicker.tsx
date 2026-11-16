import { useEffect, useRef, useState } from "react";
import { Loader2, MapPin, Search } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { loadGoogleMaps } from "@/lib/maps";
import { geocodeAddress, type GeoResult } from "@/lib/geo.functions";
import { toast } from "sonner";

type Value = { address: string | null; latitude: number | null; longitude: number | null };

export function LocationPicker({
  value,
  onChange,
  readOnly = false,
  height = 260,
}: {
  value: Value;
  onChange?: (value: Value) => void;
  readOnly?: boolean;
  height?: number;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<google.maps.Map | null>(null);
  const markerRef = useRef<google.maps.Marker | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const [ready, setReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<GeoResult[]>([]);
  const geocode = useServerFn(geocodeAddress);

  useEffect(() => {
    let cancelled = false;
    loadGoogleMaps()
      .then(() => {
        if (cancelled || !containerRef.current || !window.google) return;
        // Standaardlocatie: Eliksemstraat 26, 3400 Landen
        const center = {
          lat: value.latitude ?? 50.7850992,
          lng: value.longitude ?? 5.0245011,
        };
        const map = new window.google.maps.Map(containerRef.current, {
          center,
          zoom: value.latitude ? 17 : 16,
          mapTypeId: "hybrid",
          clickableIcons: false,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: false,
        });
        mapRef.current = map;
        if (value.latitude != null && value.longitude != null) {
          markerRef.current = new window.google.maps.Marker({ position: center, map });
        }
        if (!readOnly) {
          map.addListener("click", (event: google.maps.MapMouseEvent) => {
            const pos = event.latLng;
            if (!pos) return;
            if (markerRef.current) markerRef.current.setPosition(pos);
            else markerRef.current = new window.google!.maps.Marker({ position: pos, map });
            onChangeRef.current?.({
              address: value.address,
              latitude: pos.lat(),
              longitude: pos.lng(),
            });
          });
        }
        setReady(true);
      })
      .catch((error: Error) => setMapError(error.message));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!ready || !mapRef.current || value.latitude == null || value.longitude == null) return;
    const pos = { lat: value.latitude, lng: value.longitude };
    if (markerRef.current) markerRef.current.setPosition(pos);
    else markerRef.current = new window.google!.maps.Marker({ position: pos, map: mapRef.current });
    mapRef.current.setCenter(pos);
    mapRef.current.setZoom(17);
  }, [ready, value.latitude, value.longitude]);

  const search = async () => {
    if (query.trim().length < 3) return;
    setSearching(true);
    try {
      const response = await geocode({ data: { address: query.trim() } });
      if (response.error) toast.error(response.error);
      setResults(response.results);
      if (response.results.length === 0 && !response.error) toast.info("Geen adres gevonden.");
    } catch {
      toast.error("Adres zoeken lukte niet.");
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="space-y-3">
      {!readOnly && (
        <div className="space-y-2">
          <div className="flex gap-2">
            <Input
              value={query}
              placeholder="Zoek een adres"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void search();
                }
              }}
            />
            <Button type="button" variant="secondary" onClick={() => void search()} disabled={searching}>
              {searching ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
            </Button>
          </div>
          {results.length > 0 && (
            <ul className="divide-y rounded-xl border">
              {results.map((r) => (
                <li key={`${r.latitude}-${r.longitude}-${r.address}`}>
                  <button
                    type="button"
                    className="flex w-full items-start gap-2 px-3 py-2 text-left text-sm hover:bg-accent"
                    onClick={() => {
                      onChange?.({
                        address: r.address,
                        latitude: r.latitude,
                        longitude: r.longitude,
                      });
                      setResults([]);
                      setQuery("");
                    }}
                  >
                    <MapPin className="mt-0.5 size-4 shrink-0 text-primary" />
                    {r.address}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border bg-muted" style={{ height }}>
        {mapError ? (
          <div className="flex h-full items-center justify-center px-4 text-center text-sm text-muted-foreground">
            {mapError}
          </div>
        ) : (
          <div ref={containerRef} className="h-full w-full" />
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        {value.address
          ? value.address
          : readOnly
            ? "Geen locatie gekozen."
            : "Zoek een adres of klik op de kaart om een speld te zetten."}
      </p>
    </div>
  );
}
