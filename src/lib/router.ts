/** Hash routing: every deep link has to work on static hosting. */

import { useEffect, useState } from "react";

export type Route =
  | { name: "landing" }
  | { name: "registry" }
  | { name: "watch"; id: string }
  | { name: "ledger" }
  | { name: "verdict"; id: string }
  | { name: "register" }
  | { name: "guard"; query: string }
  | { name: "consensus" }
  | { name: "notfound"; path: string };

export function parseRoute(hash: string): Route {
  const withoutHash = hash.replace(/^#/, "");
  const [pathPart, queryPart] = withoutHash.split("?");
  const clean = (pathPart ?? "").replace(/^\/+/, "").replace(/\/+$/, "");
  const query = new URLSearchParams(queryPart ?? "");
  if (clean === "") {
    return { name: "landing" };
  }
  const [head, tail] = clean.split("/");
  switch (head) {
    case "registry":
      return { name: "registry" };
    case "watch":
      return tail ? { name: "watch", id: decodeURIComponent(tail) } : { name: "registry" };
    case "ledger":
      return { name: "ledger" };
    case "verdict":
      return tail ? { name: "verdict", id: decodeURIComponent(tail) } : { name: "ledger" };
    case "register":
      return { name: "register" };
    case "guard":
      return { name: "guard", query: query.get("q") ?? "" };
    case "consensus":
      return { name: "consensus" };
    default:
      return { name: "notfound", path: clean };
  }
}

export function href(path: string): string {
  return `#/${path}`;
}

export function watchHref(id: number): string {
  return `#/watch/${id}`;
}

export function verdictHref(id: number): string {
  return `#/verdict/${id}`;
}

export function useRoute(): Route {
  const [hash, setHash] = useState<string>(() =>
    typeof window === "undefined" ? "" : window.location.hash,
  );

  useEffect(() => {
    const onChange = () => {
      setHash(window.location.hash);
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);

  return parseRoute(hash);
}

export function navigate(path: string): void {
  window.location.hash = path;
}
