import { useEffect } from "react";

export function useHotkeys(
  combo: { key: string; metaOrCtrl?: boolean },
  handler: (event: KeyboardEvent) => void,
) {
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== combo.key.toLowerCase()) return;
      if (combo.metaOrCtrl && !(event.metaKey || event.ctrlKey)) return;
      handler(event);
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [combo.key, combo.metaOrCtrl, handler]);
}
