import { useEffect, useMemo, useState } from "react";
import { eventLiveState, eventHasStream } from "../lib/liveWindow.js";

// Re-evaluates an event's live window on a timer so the badge and player switch
// on and off by themselves while a visitor keeps the page open. Re-checks every
// 20 seconds — accurate enough for a countdown, cheap enough to leave running.
export function useEventLive(event) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!event) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 20000);
    return () => window.clearInterval(timer);
  }, [event]);

  return useMemo(() => {
    if (!event) return { live: false, startsAt: null, endsAt: null, hasStream: false };
    return { ...eventLiveState(event, now), hasStream: eventHasStream(event) };
  }, [event, now]);
}
