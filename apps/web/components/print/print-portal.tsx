"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import "./print.css";

/**
 * A printable document of its own (DESIGN.md §7.8). The children are mounted beside the app, hidden
 * on screen, and are the only thing on paper: no shell, no buttons. The print dialog opens once they
 * are in the page. Give it a new `key` to print again.
 */
export function PrintPortal({ children }: { children: ReactNode }) {
  const printed = useRef(false);
  useEffect(() => {
    // Once per mount, also when React runs effects twice.
    if (printed.current) return;
    printed.current = true;
    window.print();
  }, []);

  return createPortal(
    <div className="print-root">
      {/* Here rather than in the stylesheet, so the page size applies only while this is mounted. */}
      <style>{"@page { size: A4 portrait; margin: 10mm; }"}</style>
      {children}
    </div>,
    document.body,
  );
}
