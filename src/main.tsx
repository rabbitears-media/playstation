import { createRoot } from "react-dom/client";
import { browserPlatform } from "./platform/browser";
import { App } from "./ui/app";
import "./ui/styles.css";

// The app is laid out at 1920×1080 and scaled to whatever the screen is.
const fit = () =>
  document.documentElement.style.setProperty(
    "--scale",
    String(Math.min(window.innerWidth / 1920, window.innerHeight / 1080)),
  );
fit();
window.addEventListener("resize", fit);

createRoot(document.getElementById("root")!).render(<App platform={browserPlatform()} />);
