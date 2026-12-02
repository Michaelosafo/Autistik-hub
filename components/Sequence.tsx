"use client";

/**
 * Keep homepage copy visible and accessible immediately. Scroll-triggered word
 * splitting and reveal observers added work during scrolling without adding
 * useful content.
 */
export function Words({ text }: { text: string; delay?: number }) {
  return <span>{text}</span>;
}

export function SeqReveal() {
  return null;
}
