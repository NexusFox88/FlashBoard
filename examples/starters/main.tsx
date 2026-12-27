import "./report.css";
import React from "react";
import { createRoot } from "react-dom/client";
import { Report } from "./report";
createRoot(document.querySelector("main")!).render(
  <Report id="saas-revenue" />,
);
