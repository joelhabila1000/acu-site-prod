import { useEffect, useRef, useState } from "react";
import "./Reveal.css";

/**
 * Fades/slides its children in when they scroll into view.
 *
 * Falls back to "already visible" when the user prefers reduced motion or the
 * browser has no IntersectionObserver, so content is never left hidden.
 */
export default function Reveal({
  as: Tag = "div",
  variant = "up",
  delay = 0,
  className = "",
  children,
  ...rest
}) {
  const ref = useRef(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;

    const prefersReduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (!el || prefersReduced || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return undefined;
    }

    // Anything already on screen at mount is shown straight away. This avoids
    // a blank first paint (and blank full-page captures) for above-the-fold
    // content that may never report an intersection.
    const { top, bottom } = el.getBoundingClientRect();
    if (top < window.innerHeight && bottom > 0) {
      setVisible(true);
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setVisible(true);
            observer.disconnect();
          }
        });
      },
      { threshold: 0.15, rootMargin: "0px 0px -60px 0px" },
    );

    observer.observe(el);

    // Safety net: if the observer never fires (headless capture, print, an
    // already-visible element that never reports an intersection, or a
    // connector that drops the callback), reveal anyway so content is never
    // left at opacity 0.
    const fallback = setTimeout(() => setVisible(true), 1500);

    return () => {
      clearTimeout(fallback);
      observer.disconnect();
    };
  }, []);

  return (
    <Tag
      ref={ref}
      className={`reveal reveal-${variant} ${visible ? "is-visible" : ""} ${className}`.trim()}
      style={delay ? { transitionDelay: `${delay}ms` } : undefined}
      {...rest}
    >
      {children}
    </Tag>
  );
}
