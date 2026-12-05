import { useState, type FormEvent } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/lib/auth-context";

export function AuthModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { signIn, signUp, requestPasswordReset } = useAuth();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [signupDone, setSignupDone] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [resetSent, setResetSent] = useState(false);

  function reset() {
    setEmail("");
    setPassword("");
    setError(null);
    setBusy(false);
    setSignupDone(false);
    setForgot(false);
    setResetSent(false);
  }

  async function handleReset(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const result = await requestPasswordReset(email);
    setBusy(false);
    if (result.error) {
      setError("We couldn't send the email just now. Please try again later.");
      return;
    }
    setResetSent(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const result =
      mode === "signin" ? await signIn(email, password) : await signUp(email, password);
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    if (mode === "signup") {
      // Depending on the project's Supabase auth settings, signup may require
      // email confirmation before a session exists -- show a clear next step
      // rather than assuming instant sign-in.
      setSignupDone(true);
      return;
    }
    reset();
    onOpenChange(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        onOpenChange(v);
        if (!v) reset();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{forgot ? "Reset your password" : mode === "signin" ? "Sign in" : "Create an account"}</DialogTitle>
          <DialogDescription>
            {forgot
              ? "We'll email you a link to choose a new one."
              : mode === "signin"
              ? "Sign in to save designs and place orders."
              : "Create an account to save designs and place orders."}
          </DialogDescription>
        </DialogHeader>

        {forgot ? (
          <form onSubmit={handleReset} className="space-y-4">
            {resetSent ? (
              <p className="text-sm">
                If there is an account for <strong>{email}</strong>, a reset link is on its way. Check junk mail too.
              </p>
            ) : (
              <>
                <div className="space-y-2">
                  <Label htmlFor="reset-email">Email</Label>
                  <Input id="reset-email" type="email" required autoComplete="email"
                    value={email} onChange={(e) => setEmail(e.target.value)} />
                </div>
                {error && <p className="text-sm text-destructive">{error}</p>}
                <Button type="submit" disabled={busy} className="w-full">
                  {busy ? "Sending…" : "Send reset link"}
                </Button>
              </>
            )}
            <button type="button" className="w-full text-center text-xs text-muted-foreground underline"
              onClick={() => { setForgot(false); setResetSent(false); setError(null); }}>
              Back to sign in
            </button>
          </form>
        ) : signupDone ? (
          <div className="space-y-4">
            <p className="text-sm">
              Check <strong>{email}</strong> for a confirmation link, then sign in.
            </p>
            <Button
              type="button"
              onClick={() => {
                setMode("signin");
                setSignupDone(false);
                setPassword("");
              }}
              className="w-full"
            >
              Back to sign in
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="auth-email">Email</Label>
              <Input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="auth-password">Password</Label>
              <Input
                id="auth-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
              />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            {mode === "signin" && (
              <button type="button" className="text-xs text-muted-foreground underline"
                onClick={() => { setForgot(true); setError(null); setPassword(""); }}>
                Forgot password?
              </button>
            )}
            <Button type="submit" disabled={busy} className="w-full">
              {busy ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {mode === "signin" ? "Signing in…" : "Creating account…"}
                </>
              ) : mode === "signin" ? (
                "Sign in"
              ) : (
                "Create account"
              )}
            </Button>
            <button
              type="button"
              onClick={() => {
                setMode(mode === "signin" ? "signup" : "signin");
                setError(null);
              }}
              className="w-full text-center text-xs text-muted-foreground underline"
            >
              {mode === "signin" ? "Need an account? Sign up" : "Already have an account? Sign in"}
            </button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
