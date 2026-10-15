// slopacc.com's studio and editor (Takeframe), rendered into #root.
import { createRoot } from "react-dom/client";
import "./styles.css";
import { AccountProvider } from "./ui/account.tsx";
import { App } from "./ui/App.tsx";

createRoot(document.getElementById("root") as HTMLElement).render(
  <AccountProvider>
    <App />
  </AccountProvider>,
);
