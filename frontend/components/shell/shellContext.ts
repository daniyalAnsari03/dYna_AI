"use client";

import { createContext, useContext } from "react";

/** What the parts of a page may ask of the frame around it; apart from the frame, so they do not load all of it. */
export type Shell = { openDrawer: () => void };
export const ShellContext = createContext<Shell>({ openDrawer: () => {} });
export const useShell = () => useContext(ShellContext);
