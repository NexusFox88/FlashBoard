"use client";
import { useEffect, useState } from "react";
import { Saved } from "./saved";
import "@flash_board/react/styles.css";

async function send(action, account) {
  const response = await fetch("/api/viewer", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, account }),
  });
  if (!response.ok) throw new Error("Grant rejected");
  return response.json();
}
export default function Home() {
  const [grant, setGrant] = useState(null);
  const [country, setCountry] = useState("");
  const [busy, setBusy] = useState(true);
  async function change(account) {
    setGrant(null);
    setBusy(true);
    await send(account ? "login" : "logout", account);
    if (account) setGrant(await send("custom"));
    setBusy(false);
  }
  useEffect(() => {
    void change("Ada");
  }, []);
  const filters = country
    ? [{ field: "country", op: "eq", value: country }]
    : [];
  return (
    <main style={{ maxWidth: 720, margin: "auto" }}>
      <style>{`body { color:#123456; background:white } @media (prefers-color-scheme: dark) { body{color:#e5edff;background:#141b26} .fb-dashboard{--fb-text:#e5edff;--fb-surface:#141b26} }`}</style>
      <div id="host">Host app</div>
      <button disabled={busy} onClick={() => change("Ben")}>
        Beta
      </button>
      <button disabled={busy} onClick={() => change(null)}>
        Logout
      </button>
      <button disabled={!grant} onClick={() => setCountry(country ? "" : "US")}>
        {country ? "All" : "US"}
      </button>
      {grant ? (
        <Saved grant={grant} filters={filters} />
      ) : (
        <p>{busy ? "Signing in" : "Signed out"}</p>
      )}
    </main>
  );
}
