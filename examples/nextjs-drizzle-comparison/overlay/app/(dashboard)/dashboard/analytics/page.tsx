import { randomUUID } from "node:crypto";
import Report from "../../../../flashboard/Report";
export const dynamic = "force-dynamic";
export default async function AnalyticsPage() {
  const endpoint = "/api/flashboard";
  return (
    <main
      style={{
        width: "100%",
        boxSizing: "border-box",
        minWidth: 0,
        padding: "24px",
      }}
    >
      <Report endpoint={endpoint} viewerKey={randomUUID()} />
    </main>
  );
}
