import React from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import "@flash_board/react/styles.css";
import "./style.css";
import { Showcase } from "./showcase";
const root = document.getElementById("root")!;
if (
  location.pathname.endsWith("/sample.html") ||
  new URLSearchParams(location.search).get("embed") === "1"
) {
  void import("./sample-view").then(({ Sample }) =>
    createRoot(root).render(<Sample />),
  );
} else if (root.firstElementChild) hydrateRoot(root, <Showcase />);
else createRoot(root).render(<Showcase />);
