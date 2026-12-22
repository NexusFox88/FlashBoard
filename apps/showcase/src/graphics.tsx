import React from "react";

const paths = {
  play: "M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0 M10 8.5l5.5 3.5-5.5 3.5z",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  down: "M12 4v16m-6-6 6 6 6-6",
  external: "M5 19 19 5M6 5h13v13",
  chevron: "m6 9 6 6 6-6",
  terminal: "m4 6 6 6-6 6m8 0h8",
  calendar: "M3 6a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v14H3ZM8 3v4m8-4v4M3 10h18",
  download: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
  copy: "M8 8h12v13H8z M15 5V3H3v13h2",
  menu: "M3 8h18M3 16h18",
  close: "M5 5l14 14M19 5 5 19",
  check: "m4 12 5 5L20 6",
  expand: "M9 4H4v5m11-5h5v5M9 20H4v-5m11 5h5v-5",
  back: "M20 12H4m6-6-6 6 6 6",
  desktop: "M2 4h20v13H2ZM12 17v3m-5 0h10",
  phone: "M6 2h12v20H6ZM11 19h2",
};
export function Icon({
  name,
  size = 16,
}: {
  name: keyof typeof paths;
  size?: number;
}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function Github() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M12 .5a11.8 11.8 0 0 0-3.73 23c.6.1.81-.26.81-.57v-2.2c-3.3.72-4-1.4-4-1.4-.55-1.37-1.33-1.73-1.33-1.73-1.07-.74.09-.73.09-.73 1.18.08 1.81 1.22 1.81 1.22 1.06 1.8 2.77 1.28 3.45.98.1-.76.41-1.28.75-1.57-2.64-.3-5.41-1.32-5.41-5.9 0-1.3.46-2.37 1.22-3.2-.12-.3-.53-1.52.12-3.17 0 0 1-.32 3.26 1.22a11 11 0 0 1 5.94 0c2.26-1.54 3.26-1.22 3.26-1.22.65 1.65.24 2.87.12 3.17a4.6 4.6 0 0 1 1.22 3.2c0 4.59-2.78 5.6-5.43 5.9.42.36.8 1.09.8 2.2v3.23c0 .31.21.68.82.57A11.8 11.8 0 0 0 12 .5Z" />
    </svg>
  );
}
