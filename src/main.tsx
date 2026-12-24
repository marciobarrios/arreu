import "@fontsource-variable/bodoni-moda/wght.css";
import "@fontsource-variable/libre-franklin/wght.css";
import "@fontsource/share-tech-mono/400.css";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";

createRoot(document.getElementById("root")!).render(<App />);

if (import.meta.env.PROD && "serviceWorker" in navigator) addEventListener("load", () => void navigator.serviceWorker.register("/sw.js").catch(console.error));
