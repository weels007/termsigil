import { useEffect } from "react";
import { Layout } from "./components/Layout";
import { EmptyState } from "./components/States";
import { href, useRoute, type Route } from "./lib/router";
import { ConsensusPage } from "./pages/Consensus";
import { GuardCheckPage } from "./pages/GuardCheck";
import { LandingPage } from "./pages/Landing";
import { RegisterPage } from "./pages/Register";
import { RegistryPage } from "./pages/Registry";
import { VerdictDetailPage } from "./pages/VerdictDetail";
import { VerdictLedgerPage } from "./pages/VerdictLedger";
import { WatchDetailPage } from "./pages/WatchDetail";

const TITLES: Record<Route["name"], string> = {
  landing: "Termsigil — the seal on the terms you accepted",
  registry: "Watch Registry — Termsigil",
  watch: "Watch — Termsigil",
  ledger: "Verdict Ledger — Termsigil",
  verdict: "Verdict — Termsigil",
  register: "Register a Watch — Termsigil",
  guard: "Guard Check — Termsigil",
  consensus: "How Consensus Works — Termsigil",
  notfound: "Not in the ledger — Termsigil",
};

export default function App() {
  const route = useRoute();

  useEffect(() => {
    document.title = TITLES[route.name];
  }, [route.name]);

  return (
    <Layout route={route}>
      {route.name === "landing" ? <LandingPage /> : null}
      {route.name === "registry" ? <RegistryPage /> : null}
      {route.name === "watch" ? <WatchDetailPage id={route.id} /> : null}
      {route.name === "ledger" ? <VerdictLedgerPage /> : null}
      {route.name === "verdict" ? <VerdictDetailPage id={route.id} /> : null}
      {route.name === "register" ? <RegisterPage /> : null}
      {route.name === "guard" ? <GuardCheckPage initialQuery={route.query} /> : null}
      {route.name === "consensus" ? <ConsensusPage /> : null}
      {route.name === "notfound" ? (
        <>
          <p className="kicker">Not in the ledger</p>
          <h1 className="page-title">No such entry</h1>
          <EmptyState title="That page is not part of this gazette.">
            <p>
              <a href={href("registry")}>Browse the watch registry</a> or{" "}
              <a href={href("ledger")}>the verdict ledger</a>.
            </p>
          </EmptyState>
        </>
      ) : null}
    </Layout>
  );
}
