import { createRoot } from "react-dom/client";
import PublicApp from "./apps/PublicApp";
import "./index.css";
import { setupAppRuntime } from "./lib/appRuntime";

setupAppRuntime();

createRoot(document.getElementById("root")!).render(<PublicApp />);
