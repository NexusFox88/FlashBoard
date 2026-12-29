import React, { useState } from "react";
export function InstallSnippet({
  text,
  label,
}: {
  text: string;
  label: string;
}) {
  const [message, setMessage] = useState("");
  return (
    <div className="install-snippet">
      <div>
        <span>{label}</span>
        <button
          type="button"
          aria-label={"Copy " + label}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setMessage("Copied");
            } catch {
              setMessage("Select the code to copy");
            }
          }}
        >
          <span aria-live="polite">{message || "Copy"}</span>
        </button>
      </div>
      <pre tabIndex={0}>
        <code>{text}</code>
      </pre>
    </div>
  );
}
