import { isTauri } from "@tauri-apps/api/core";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import BoopiApp from "./BoopiApp";
import "./styles.css";

if (!isTauri()) createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BoopiApp />
  </StrictMode>,
);
