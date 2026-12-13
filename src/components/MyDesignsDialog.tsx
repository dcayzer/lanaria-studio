import { useEffect, useMemo, useState } from "react";
import { DESIGN_CATEGORIES } from "@/lib/motif-library";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, Trash2 } from "lucide-react";

export interface DesignSummary {
  id: string;
  name: string;
  thumbnail_url: string | null;
  updated_at: string;
  category?: string | null;
}

/** Saved designs still being worked on, by the name the designer gave them. */
const NEEDS_WORK = "Needs work";
function needsWork(name: string): boolean {
  return /\bwork on\b|-\s*fix\b/i.test(name);
}

export function MyDesignsDialog({
  open,
  onOpenChange,
  designs,
  loading,
  currentDesignId,
  currentDesignName,
  currentDesignCategory,
  onSave,
  onSaveAsNew,
  onLoad,
  onDelete,
  onSetCategory,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  designs: DesignSummary[];
  loading: boolean;
  currentDesignId: string | null;
  currentDesignName: string;
  currentDesignCategory: string | null;
  onSave: (name: string, category: string | null) => Promise<void>;
  onSaveAsNew: (name: string, category: string | null) => Promise<void>;
  onLoad: (id: string) => void;
  onDelete: (id: string) => Promise<{ error: string | null }>;
  onSetCategory: (id: string, category: string | null) => Promise<{ error: string | null }>;
}) {
  const [name, setName] = useState(currentDesignName);
  const [category, setCategory] = useState<string>(currentDesignCategory ?? "");
  const [filter, setFilter] = useState("All");
  // Each time the dialog opens, start from the design that is loaded now.
  useEffect(() => {
    if (!open) return;
    setName(currentDesignName);
    setCategory(currentDesignCategory ?? "");
  }, [open, currentDesignName, currentDesignCategory]);
  const chips = useMemo(() => {
    const present = new Set(designs.map((d) => d.category ?? "Other"));
    const list = [...present].sort((a, b) => (a === "Other" ? 1 : b === "Other" ? -1 : a.localeCompare(b)));
    if (designs.some((d) => needsWork(d.name))) list.push(NEEDS_WORK);
    return list;
  }, [designs]);
  const shown = useMemo(() => {
    const list =
      filter === "All"
        ? designs
        : filter === NEEDS_WORK
          ? designs.filter((d) => needsWork(d.name))
          : designs.filter((d) => (d.category ?? "Other") === filter);
    if (filter !== "All") return list;
    // Grouped by category, newest first within each, like the motif library.
    return [...list].sort(
      (a, b) =>
        (a.category ?? "\uffff").localeCompare(b.category ?? "\uffff") ||
        b.updated_at.localeCompare(a.updated_at),
    );
  }, [designs, filter]);
  const [saving, setSaving] = useState(false);
  const [savingNew, setSavingNew] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleSave() {
    if (!name.trim()) return;
    setSaving(true);
    try {
      await onSave(name.trim(), category || null);
    } catch {
      /* error already surfaced by saveDesign */
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveAsNew() {
    if (!name.trim()) return;
    setSavingNew(true);
    try {
      await onSaveAsNew(name.trim(), category || null);
    } catch {
      /* error already surfaced by saveDesign */
    } finally {
      setSavingNew(false);
    }
  }

  async function handleDelete(id: string) {
    setDeleteError(null);
    setDeletingId(id);
    const { error } = await onDelete(id);
    setDeletingId(null);
    if (error) setDeleteError(error);
  }

  const busy = saving || savingNew;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>My Designs</DialogTitle>
          <DialogDescription>
            Save your current design, or load and manage designs you've saved before.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 rounded-md border border-border bg-secondary/30 p-4">
          <Label htmlFor="design-name" className="font-serif text-sm">
            {currentDesignId ? "Design name" : "Save current design as"}
          </Label>
          <Input
            id="design-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Whippet circle for Mum"
            maxLength={80}
          />
          <Label htmlFor="design-category" className="font-serif text-sm">
            Category
          </Label>
          <select
            id="design-category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">Other</option>
            {DESIGN_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <div className="flex flex-wrap gap-2">
            <Button onClick={handleSave} disabled={busy || !name.trim()}>
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : currentDesignId ? (
                "Save changes"
              ) : (
                "Save"
              )}
            </Button>
            {currentDesignId && (
              <Button
                type="button"
                variant="secondary"
                onClick={handleSaveAsNew}
                disabled={busy || !name.trim()}
              >
                {savingNew ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save as new"}
              </Button>
            )}
          </div>
          {currentDesignId && (
            <p className="text-[11px] italic text-muted-foreground">
              "Save changes" updates the design you currently have loaded.
              "Save as new" creates a separate copy and switches to it.
            </p>
          )}
        </div>


        {deleteError && <p className="text-sm text-destructive">{deleteError}</p>}

        <div className="space-y-2">
          <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
            Saved designs
          </p>
          {loading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : designs.length === 0 ? (
            <p className="rounded-md border border-dashed border-border bg-secondary/40 px-4 py-8 text-center text-xs italic text-muted-foreground">
              No saved designs yet.
            </p>
          ) : (
            <>
            {chips.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {["All", ...chips].map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={filter === c}
                    onClick={() => setFilter(c)}
                    className={`rounded-full border px-3 py-1 text-xs ${
                      filter === c
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-foreground"
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {shown.map((d) => (
                <div
                  key={d.id}
                  className={`rounded-md border p-2 ${
                    d.id === currentDesignId
                      ? "border-primary bg-primary/10"
                      : "border-border bg-secondary/40"
                  }`}
                >
                  <button type="button" onClick={() => onLoad(d.id)} className="block w-full">
                    <div className="aspect-square w-full overflow-hidden rounded bg-secondary">
                      {d.thumbnail_url ? (
                        <img
                          src={d.thumbnail_url}
                          alt={d.name}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-[10px] italic text-muted-foreground">
                          No preview
                        </div>
                      )}
                    </div>
                    <p className="mt-1 truncate text-xs font-medium">{d.name}</p>
                    <p className="truncate text-[10px] text-muted-foreground">
                      {new Date(d.updated_at).toLocaleDateString()}
                    </p>
                  </button>
                  <select
                    aria-label={`Category for ${d.name}`}
                    value={d.category ?? ""}
                    onChange={async (e) => {
                      const { error } = await onSetCategory(d.id, e.target.value || null);
                      setDeleteError(error ? `Couldn't change the category: ${error}` : null);
                    }}
                    className="mt-1 h-7 w-full rounded border border-input bg-background px-1 text-[11px] text-foreground"
                  >
                    <option value="">Other</option>
                    {DESIGN_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => handleDelete(d.id)}
                    disabled={deletingId === d.id}
                    className="mt-1 h-7 w-full text-xs text-destructive hover:text-destructive"
                  >
                    {deletingId === d.id ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <>
                        <Trash2 className="mr-1 h-3 w-3" />
                        Delete
                      </>
                    )}
                  </Button>
                </div>
              ))}
            </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
