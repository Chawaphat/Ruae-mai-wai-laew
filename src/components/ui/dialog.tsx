"use client";

import { createContext, useContext, useEffect, useRef } from "react";
import { cn } from "@/lib/utils/cn";

// Open dialogs, oldest first: Escape only closes the topmost one when dialogs are stacked.
const openDialogs: symbol[] = [];

const InlineContext = createContext(false);

/** Dialogs rendered directly inside show only their content, so they can serve as tab panels. */
export function InlineDialogs({ children }: { children: React.ReactNode }) {
  return <InlineContext.Provider value>{children}</InlineContext.Provider>;
}

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  const inline = useContext(InlineContext);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  useEffect(() => {
    if (inline) return;
    const id = Symbol("dialog");
    openDialogs.push(id);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && openDialogs[openDialogs.length - 1] === id) closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      openDialogs.splice(openDialogs.indexOf(id), 1);
    };
  }, [inline]);
  if (inline) return <InlineContext.Provider value={false}>{children}</InlineContext.Provider>;
  return (
    <div className="fixed inset-0 z-20 flex items-end justify-center bg-black/30 sm:items-center sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className={cn("max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-surface p-4 shadow-lg sm:max-h-[90vh] sm:rounded-2xl sm:p-5", wide ? "max-w-2xl" : "max-w-md")} onClick={(e) => e.stopPropagation()}>
        <h2 className="mb-3 text-lg font-semibold">{title}</h2>
        {children}
      </div>
    </div>
  );
}
