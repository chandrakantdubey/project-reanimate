"use client";
import { useEffect } from "react";

/** Evidence groups are collapsible; when a citation link targets a card, open its group and scroll to it */
export function EvidenceAnchorOpener() {
  useEffect(() => {
    const open = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!id.startsWith("ev-")) return;
      const el = document.getElementById(id);
      if (!el) return;
      const group = el.closest("details");
      if (group && !group.open) group.open = true;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.animate?.([{ outline: "2px solid #7ee787" }, { outline: "2px solid transparent" }], { duration: 1600 });
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);
  return null;
}
