"use client";

/**
 * Homepage copy stays visible immediately. The old scroll-triggered word
 * splitting and reveal observers forced repeated layout/paint work on phones.
 */
export const typedMs = (text: string, speed = 34) =>
  Math.ceil(text.length / Math.max(1, Math.round(text.length / 45))) * (speed + 15);

export function Words({ text }: { text: string; delay?: number }) {
  return <span>{text}</span>;
}

export function SeqReveal() {
  return null;
}
