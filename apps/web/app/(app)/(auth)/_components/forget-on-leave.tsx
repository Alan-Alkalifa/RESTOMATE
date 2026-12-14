"use client";

import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * With Cache Components, Next hides a page you leave (`<Activity>`) and keeps its state, so what was
 * typed here, the password included, would still be there for whoever uses the device next
 * (BUG-021). On leaving, this empties the inputs and starts the form again from nothing.
 */
export function ForgetOnLeave({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const gone = useRef(false);
  const [visit, setVisit] = useState(0);

  useLayoutEffect(() => {
    const node = box.current;
    gone.current = false;
    return () => {
      gone.current = true;
      // Development runs effects twice on mount; only a page that stays gone is emptied.
      queueMicrotask(() => {
        if (!gone.current) return;
        // The old inputs outlive their removal from the tree, so their values go first.
        node?.querySelectorAll("input").forEach((input) => {
          input.value = "";
          input.defaultValue = "";
        });
        setVisit((n) => n + 1);
      });
    };
  }, []);

  return (
    <div ref={box} className="contents">
      <Fragment key={visit}>{children}</Fragment>
    </div>
  );
}
