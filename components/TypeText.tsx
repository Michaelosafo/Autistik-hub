"use client";

/**
 * Text is rendered immediately. The previous letter-by-letter effect repeatedly
 * scheduled timers and forced React updates while the homepage was scrolling,
 * which made the page feel slow on mobile devices.
 */
export default function TypeText({ text }: { text: string; speed?: number; delay?: number; sound?: boolean; human?: boolean }) {
  return <span className="tt">{text}</span>;
}
