import { useEffect, useState } from "react";
import { LogIn, LogOut, Loader2 } from "lucide-react";
import { request } from "./api";
export function Account({ onSuccess }: { onSuccess: () => void }) {
  const [register, setRegister] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [user, setUser] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void request<{ user: { email: string } }>(
      "/auth/me",
      undefined,
      controller.signal,
    )
      .then((result) => setUser(result.user.email))
      .catch(() => {});
    return () => controller.abort();
  }, []);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await request<{ user: { email: string } }>(
        `/auth/${register ? "register" : "login"}`,
        { email, password },
      );
      setUser(result.user.email);
      setPassword("");
      onSuccess();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="account">
      <h3>Backend account</h3>
      {user ? (
        <>
          <p>Signed in as {user}</p>
          <button
            className="button secondary"
            onClick={async () => {
              try {
                await request("/auth/logout", {});
                setUser("");
                onSuccess();
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            <LogOut size={13} />
            Sign out
          </button>
        </>
      ) : (
        <form onSubmit={(event) => void submit(event)}>
          <p>Sign in to load runs and generate kernels.</p>
          <label>
            Email
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label>
            Password
            <input
              type="password"
              required
              minLength={12}
              maxLength={128}
              autoComplete={register ? "new-password" : "current-password"}
              placeholder="At least 12 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <button className="button primary" disabled={busy}>
            {busy ? (
              <Loader2 size={13} className="spin" />
            ) : (
              <LogIn size={13} />
            )}{" "}
            {register ? "Create account" : "Sign in"}
          </button>
          <button
            type="button"
            className="account-toggle"
            onClick={() => {
              setRegister(!register);
              setError("");
            }}
          >
            {register
              ? "Already have an account? Sign in"
              : "New here? Create an account"}
          </button>
        </form>
      )}
      {error && (
        <p className="account-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
