"use client";

import { useRef } from "react";

/** A small, dependency-free code editor: monospace, line numbers, Tab indents, Enter keeps indentation.
 *  Pasting is blocked during company interviews and reported through `onPasteAttempt`. */
export function CodeEditor({ value, onChange, language, onKey, onPasteAttempt, disabled }: {
  value: string; onChange: (v: string) => void; language: string; disabled?: boolean;
  onKey?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void; onPasteAttempt?: (chars: number) => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const lines = Math.max(1, value.split("\n").length);

  function insert(text: string, el: HTMLTextAreaElement, removeBefore = 0) {
    const { selectionStart: s, selectionEnd: e } = el;
    const next = value.slice(0, s - removeBefore) + text + value.slice(e);
    onChange(next);
    requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = s - removeBefore + text.length; });
  }

  function keyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    onKey?.(e);
    const el = e.currentTarget;
    if (e.key === "Tab" && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      if (e.shiftKey) {
        const start = value.lastIndexOf("\n", el.selectionStart - 1) + 1;
        const n = value.slice(start).match(/^ {1,4}/)?.[0].length ?? 0;
        if (n) { onChange(value.slice(0, start) + value.slice(start + n)); requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = Math.max(start, el.selectionStart - n); }); }
      } else insert("    ", el);
    } else if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      const start = value.lastIndexOf("\n", el.selectionStart - 1) + 1;
      const indent = value.slice(start).match(/^[ \t]*/)?.[0] ?? "";
      const extra = /[:{([]\s*$/.test(value.slice(start, el.selectionStart)) ? "    " : "";
      insert("\n" + indent + extra, el);
    }
  }

  return (
    <div className="overflow-hidden rounded-control border border-border bg-navy text-cream focus-within:ring-2 focus-within:ring-soft-blue/60">
      <div className="flex items-center justify-between border-b border-cream/10 px-3 py-1.5 text-xs text-cream/70">
        <span>{language}</span><span>Tab indents · Shift+Tab outdents</span>
      </div>
      <div className="flex max-h-[26rem] min-h-[14rem]">
        <div ref={gutter} aria-hidden className="select-none overflow-hidden px-2 py-3 text-right font-mono text-xs leading-5 text-cream/35">
          {Array.from({ length: lines }, (_, i) => <div key={i}>{i + 1}</div>)}
        </div>
        <textarea ref={ref} value={value} disabled={disabled} spellCheck={false} autoCapitalize="off" autoCorrect="off"
          aria-label={`Code editor (${language})`}
          onChange={(e) => onChange(e.target.value)} onKeyDown={keyDown}
          onScroll={(e) => { if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop; }}
          onPaste={(e) => { e.preventDefault(); onPasteAttempt?.(e.clipboardData.getData("text").length); }}
          onDrop={(e) => e.preventDefault()}
          className="flex-1 resize-none overflow-auto whitespace-pre bg-transparent px-3 py-3 font-mono text-xs leading-5 text-cream outline-none" />
      </div>
    </div>
  );
}
