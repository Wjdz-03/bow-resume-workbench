import { createContext, useContext, useState } from "react";

interface HeaderSlotContextValue {
  leftEl: HTMLDivElement | null;
  rightEl: HTMLDivElement | null;
  setLeftEl: (el: HTMLDivElement | null) => void;
  setRightEl: (el: HTMLDivElement | null) => void;
}

const HeaderSlotContext = createContext<HeaderSlotContextValue | null>(null);

export function HeaderSlotProvider({ children }: { children: React.ReactNode }) {
  const [leftEl, setLeftEl] = useState<HTMLDivElement | null>(null);
  const [rightEl, setRightEl] = useState<HTMLDivElement | null>(null);

  return (
    <HeaderSlotContext.Provider
      value={{ leftEl, rightEl, setLeftEl, setRightEl }}
    >
      {children}
    </HeaderSlotContext.Provider>
  );
}

export function useHeaderSlots() {
  return useContext(HeaderSlotContext);
}
