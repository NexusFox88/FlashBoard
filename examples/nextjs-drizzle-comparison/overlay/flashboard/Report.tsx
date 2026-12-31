"use client";
import { Dashboard } from "@flash_board/sdk/react";
import "@flash_board/sdk/styles.css";
export default function Report({
  endpoint,
  viewerKey,
}: {
  endpoint: string;
  viewerKey: string;
}) {
  return (
    <Dashboard title="Analytics" endpoint={endpoint} viewerKey={viewerKey} />
  );
}
