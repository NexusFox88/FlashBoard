import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { Report } from "./components/report";
import sample from "./sample.json";
import "./app/style.css";

function Demo() {
  const [team, setTeam] = useState("acme");
  return (
    <main className="mx-auto max-w-4xl px-4 py-10 sm:py-16">
      <p className="text-sm text-slate-600 mb-3">
        FlashBoard / Recharts + shadcn/ui
      </p>
      <header className="flex flex-wrap gap-3 justify-between items-center mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">
          Sales by market
        </h1>
        <select
          aria-label="Sample team"
          value={team}
          className="rounded-md border bg-white px-2 py-1.5 text-sm"
          onChange={(e) => setTeam(e.target.value)}
        >
          <option value="acme">Acme</option>
          <option value="beta">Beta</option>
        </select>
      </header>
      <Report data={sample[team]} key={team} />
      <p className="text-sm text-slate-600 mt-6 leading-6">
        Public sample data. Both teams are bundled here.{" "}
        <a
          className="text-blue-700 underline underline-offset-4"
          href="https://nexusfox88.github.io/FlashBoard/supabase-embedded-analytics/#run"
        >
          Run the Supabase access tests locally →
        </a>
      </p>
    </main>
  );
}
createRoot(document.getElementById("root")).render(<Demo />);
