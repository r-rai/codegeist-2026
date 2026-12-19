import { useCallback, useEffect, useRef, useState } from "react";

export type Politeness = "polite" | "assertive";

export interface LiveAnnouncementState {
  polite: string;
  assertive: string;
}

/**
 * Manages polite (role="status") and assertive (role="alert") announcements
 * backed by persistent pre-mounted live regions. Repeating an identical message
 * clears and re-applies on the next animation frame so assistive technologies
 * reliably re-announce it without moving keyboard focus.
 */
export function useLiveAnnouncer() {
  const [polite, setPolite] = useState("");
  const [assertive, setAssertive] = useState("");
  const currentRef = useRef<LiveAnnouncementState>({ polite: "", assertive: "" });
  const frameRef = useRef<{ polite: number | null; assertive: number | null }>({
    polite: null,
    assertive: null,
  });

  const cancelPending = useCallback((level: Politeness) => {
    const id = frameRef.current[level];
    if (id !== null) {
      if (typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(id);
      } else {
        clearTimeout(id);
      }
      frameRef.current[level] = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      cancelPending("polite");
      cancelPending("assertive");
    };
  }, [cancelPending]);

  const announce = useCallback(
    (message: string, politeness: Politeness = "polite") => {
      const trimmed = message.trim();
      if (!trimmed) return;

      cancelPending(politeness);
      const setter = politeness === "assertive" ? setAssertive : setPolite;

      if (currentRef.current[politeness] === trimmed) {
        currentRef.current[politeness] = "";
        setter("");
        const schedule =
          typeof requestAnimationFrame === "function"
            ? requestAnimationFrame
            : (cb: () => void) => setTimeout(cb, 0) as unknown as number;
        frameRef.current[politeness] = schedule(() => {
          frameRef.current[politeness] = null;
          currentRef.current[politeness] = trimmed;
          setter(trimmed);
        });
      } else {
        currentRef.current[politeness] = trimmed;
        setter(trimmed);
      }
    },
    [cancelPending],
  );

  return { polite, assertive, announce };
}

export function LiveAnnouncer({ polite, assertive }: LiveAnnouncementState) {
  return (
    <>
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {polite}
      </div>
      <div className="sr-only" role="alert" aria-live="assertive" aria-atomic="true">
        {assertive}
      </div>
    </>
  );
}
