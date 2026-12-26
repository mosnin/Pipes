"use client";

import { createContext, useContext } from "react";

// Radix portals escape their DOM parents but retain React context. Lift only
// the menus opened inside a panel above its 200 scrim and 210 content.
export const InDialog = createContext(false);
export function useMenuLayer() {
  return useContext(InDialog) ? "z-[220]" : "z-[100]";
}
