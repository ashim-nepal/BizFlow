import { useEffect } from "react";

/** Keeps the browser tab title in sync with the active route. */
export function usePageTitle(title: string): void {
  useEffect(() => {
    document.title = title;
  }, [title]);
}
