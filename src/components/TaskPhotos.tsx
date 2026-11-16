import { useEffect, useRef, useState } from "react";
import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

type Photo = { id: string; storage_path: string; uploaded_by: string | null; url?: string };

export function TaskPhotos({ taskId }: { taskId: string }) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const load = async () => {
    const { data, error } = await supabase
      .from("task_photos")
      .select("id, storage_path, uploaded_by")
      .eq("task_id", taskId)
      .order("created_at", { ascending: false });
    if (error) {
      setLoading(false);
      return;
    }
    const withUrls = await Promise.all(
      (data ?? []).map(async (p) => {
        const { data: signed } = await supabase.storage
          .from("task-photos")
          .createSignedUrl(p.storage_path, 60 * 60);
        return { ...p, url: signed?.signedUrl } as Photo;
      }),
    );
    setPhotos(withUrls);
    setLoading(false);
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId]);

  const upload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    const { data: userData } = await supabase.auth.getUser();
    const userId = userData.user?.id;
    if (!userId) {
      setUploading(false);
      return;
    }

    for (const file of Array.from(files)) {
      if (!file.type.startsWith("image/")) {
        toast.error(`${file.name} is geen afbeelding.`);
        continue;
      }
      if (file.size > 15 * 1024 * 1024) {
        toast.error(`${file.name} is groter dan 15 MB.`);
        continue;
      }
      const ext = file.name.split(".").pop() ?? "jpg";
      const path = `${userId}/${taskId}/${crypto.randomUUID()}.${ext}`;
      const { error: uploadError } = await supabase.storage
        .from("task-photos")
        .upload(path, file, { contentType: file.type });
      if (uploadError) {
        toast.error("Uploaden lukte niet.");
        continue;
      }
      const { error: insertError } = await supabase
        .from("task_photos")
        .insert({ task_id: taskId, storage_path: path, uploaded_by: userId });
      if (insertError) toast.error("Foto opslaan lukte niet.");
    }

    setUploading(false);
    if (inputRef.current) inputRef.current.value = "";
    await load();
  };

  const remove = async (photo: Photo) => {
    const { error } = await supabase.from("task_photos").delete().eq("id", photo.id);
    if (error) {
      toast.error("Verwijderen lukte niet.");
      return;
    }
    await supabase.storage.from("task-photos").remove([photo.storage_path]);
    await load();
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => void upload(e.target.files)}
        />
        <Button
          type="button"
          variant="outline"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
        >
          {uploading ? (
            <Loader2 className="mr-2 size-4 animate-spin" />
          ) : (
            <ImagePlus className="mr-2 size-4" />
          )}
          Foto toevoegen
        </Button>
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Foto's laden…</p>
      ) : photos.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nog geen foto's bij deze taak.</p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.map((photo) => (
            <div key={photo.id} className="group relative overflow-hidden rounded-xl border">
              {photo.url ? (
                <img
                  src={photo.url}
                  alt="Foto bij de taak"
                  loading="lazy"
                  className="aspect-4/3 w-full object-cover"
                />
              ) : (
                <div className="aspect-4/3 w-full bg-muted" />
              )}
              <Button
                type="button"
                size="icon"
                variant="secondary"
                aria-label="Foto verwijderen"
                className="absolute top-2 right-2 opacity-0 transition-opacity group-hover:opacity-100"
                onClick={() => void remove(photo)}
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
