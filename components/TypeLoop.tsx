"use client";

/** Render the first headline immediately instead of running a perpetual typing loop. */
export default function TypeLoop({ words }: { words: string[]; delay?: number; speed?: number; hold?: number; intro?: boolean }) {
  return <span className="tl">{words[0] || ""}</span>;
}
