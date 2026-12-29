import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { WalletProvider } from "./hooks/useWallet";
import "./index.css";

const root = document.getElementById("root");

if (root === null) {
  throw new Error("The document has no #root element.");
}

ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <WalletProvider>
      <App />
    </WalletProvider>
  </React.StrictMode>,
);
