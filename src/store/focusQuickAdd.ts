import { create } from "zustand";

interface FocusQuickAddStore {
  isOpen: boolean;
  setOpen: (open: boolean) => void;
}

/**
 * Open state for Focus's quick add. The button that opens it is in the top
 * bar (FocusTopBarActions) and the panel belongs to the Focus page, which owns
 * the submit; this is the one piece of state both sides read.
 */
export const useFocusQuickAddStore = create<FocusQuickAddStore>((set) => ({
  isOpen: false,
  setOpen: (isOpen) => set({ isOpen }),
}));
