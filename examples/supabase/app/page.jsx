"use client";
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
} from "../components/ui/card";
import { useState } from "react";
import { Report } from "../components/report";
async function send(input) {
  return fetch("/api/revenue", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
}
export default function Page() {
  const [data, setData] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [active, setActive] = useState(false);
  async function load(action, extra = {}) {
    setBusy(true);
    setData(null);
    setError("");
    try {
      if (action !== "read") {
        const res = await send({ action, ...extra });
        if (!res.ok) {
          setActive(false);
          setError("Sign-in failed");
          return;
        }
        setActive(action === "login");
        if (action === "logout") return;
      }
      const res = await send({ action: "read" });
      const payload = await res.json();
      if (res.ok) setData(payload);
      else
        setError(res.status === 403 ? "No team access" : "Session unavailable");
    } catch {
      setError("Service unavailable");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="max-w-4xl mx-auto px-4 py-12 sm:py-20">
      <header className="flex justify-between items-center mb-7">
        <h1 className="font-semibold text-2xl tracking-tight">
          Sales by market
        </h1>
        {active && (
          <div className="flex gap-3 text-sm">
            <button disabled={busy} onClick={() => load("read")}>
              Refresh
            </button>
            <button disabled={busy} onClick={() => load("logout")}>
              Sign out
            </button>
          </div>
        )}
      </header>
      {!active && (
        <Card>
          <CardHeader>
            <CardTitle>Sign in with Supabase</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              className="flex gap-3 flex-wrap"
              onSubmit={(e) => {
                e.preventDefault();
                load(
                  "login",
                  Object.fromEntries(new FormData(e.currentTarget)),
                );
              }}
            >
              <select
                className="border rounded-md p-2"
                aria-label="Account"
                name="account"
              >
                <option value="ada">Ada · Acme</option>
                <option value="ben">Ben · Beta</option>
                <option value="cam">Cam · No team</option>
              </select>
              <input
                aria-label="Password"
                className="border rounded-md p-2 min-w-0"
                type="password"
                name="password"
                autoComplete="current-password"
                placeholder="Password"
                required
              />
              <button
                disabled={busy}
                className="rounded-md bg-blue-700 text-white px-5 py-2"
              >
                Sign in
              </button>
            </form>
            <p className="mt-5 text-sm text-slate-600">
              Local sample only. Use the password sample-only.
            </p>
          </CardContent>
        </Card>
      )}
      {busy && <p role="status">Loading…</p>}
      {error && <p role="alert">{error}</p>}
      {data && <Report data={data} />}
    </main>
  );
}
