// Shown when someone arrives from a "reset your password" email.
import { useEffect, useState, type FormEvent } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";

type State = "closed" | "choose" | "expired" | "done";

export function ResetPasswordDialog() {
  // Read the link's details before the sign-in library tidies the address.
  const [arrived] = useState(() =>
    typeof window === "undefined"
      ? { fromEmail: false, failed: false }
      : {
          fromEmail:
            new URLSearchParams(window.location.search).get("reset") === "password" ||
            window.location.hash.includes("type=recovery"),
          failed: window.location.hash.includes("error_code="),
        },
  );
  const [state, setState] = useState<State>("closed");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setState("choose");
    });
    if (arrived.fromEmail) {
      supabase.auth.getSession().then(({ data: s }) => {
        setState((now) => (now !== "closed" ? now : s.session && !arrived.failed ? "choose" : "expired"));
      });
    }
    return () => data.subscription.unsubscribe();
  }, [arrived]);

  function close() {
    setState("closed");
    setPassword("");
    setConfirm("");
    setError(null);
    // Drop the marker so a refresh does not ask again.
    window.history.replaceState(null, "", window.location.pathname);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      setError("The two passwords do not match.");
      return;
    }
    setBusy(true);
    setError(null);
    const { error: failed } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (failed) {
      setError(failed.message);
      return;
    }
    setState("done");
  }

  return (
    <Dialog open={state !== "closed"} onOpenChange={(open) => !open && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {state === "done" ? "Password changed" : state === "expired" ? "Link no longer valid" : "Choose a new password"}
          </DialogTitle>
          <DialogDescription>
            {state === "done"
              ? "You are signed in. Use your new password next time."
              : state === "expired"
                ? "Reset links work once and expire. Open Sign in and tap 'Forgot password?' for a new one."
                : "At least 8 characters."}
          </DialogDescription>
        </DialogHeader>
        {state === "choose" ? (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="new-password">New password</Label>
              <Input id="new-password" type="password" required minLength={8} autoComplete="new-password"
                value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirm-password">Repeat new password</Label>
              <Input id="confirm-password" type="password" required minLength={8} autoComplete="new-password"
                value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" disabled={busy} className="w-full">
              {busy ? "Saving…" : "Save new password"}
            </Button>
          </form>
        ) : (
          <Button type="button" onClick={close} className="w-full">Close</Button>
        )}
      </DialogContent>
    </Dialog>
  );
}
