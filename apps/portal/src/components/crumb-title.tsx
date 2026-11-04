"use client";
import { createContext, useContext, useEffect } from "react";

/** Lets a detail page name its own last breadcrumb (plan 0068): the shell keeps the title, the page sets it while it is shown. */
export const CrumbTitleContext = createContext<(title: string) => void>(() => undefined);

/** Shows `title` as the last breadcrumb while the calling page is mounted. */
export function useCrumbTitle(title: string) {
  const setTitle = useContext(CrumbTitleContext);
  useEffect(() => { setTitle(title); return () => setTitle(""); }, [title, setTitle]);
}
