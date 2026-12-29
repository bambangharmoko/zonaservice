import { createRoot } from "react-dom/client";
import AdminApp from "./apps/AdminApp";
import "./index.css";
import { setupAppRuntime } from "./lib/appRuntime";

setupAppRuntime();

createRoot(document.getElementById("root")!).render(<AdminApp />);
