import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { scheduleDeadline } from "./deadline";

export function useDeadline(at: number, fire: () => void) {
  const callback = useRef(fire);
  callback.current = fire;
  useEffect(() => {
    if (!Number.isFinite(at)) return;
    const deadline = scheduleDeadline(at, () => callback.current());
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") deadline.check();
    });
    return () => {
      deadline.cancel();
      sub.remove();
    };
  }, [at]);
}
