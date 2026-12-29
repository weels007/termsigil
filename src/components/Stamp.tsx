/** Severity wax stamps and category chips. */

import { categoryLabel } from "../lib/format";
import { normalizeCategories } from "../lib/rules";
import { SEVERITIES, type Severity } from "../lib/types";

export function Stamp({ severity, big = false }: { severity: string; big?: boolean }) {
  const sev: Severity = (SEVERITIES as string[]).includes(severity)
    ? (severity as Severity)
    : "NONE";
  return <span className={`stamp stamp-${sev}${big ? " stamp-big" : ""}`}>{sev}</span>;
}

export function CategoryChips({ categories }: { categories: string[] | string }) {
  const list = normalizeCategories(categories);
  if (list.length === 0) {
    return <span className="small">Categories: none</span>;
  }
  return (
    <>
      <span className="small">Categories: </span>
      {list.map((c) => (
        <span key={c} className="chip">
          {categoryLabel(c)}
        </span>
      ))}
    </>
  );
}
