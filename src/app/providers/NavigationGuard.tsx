import { createContext, useContext, useState, type ReactNode } from "react";
const Guard = createContext({
  unsaved: false,
  setUnsaved: (_value: boolean) => {},
});
/** Only editor navigation metadata; event data stays in the feature/service. */
export function NavigationGuard({ children }: { children: ReactNode }) {
  const [unsaved, setUnsaved] = useState(false);
  return (
    <Guard.Provider value={{ unsaved, setUnsaved }}>{children}</Guard.Provider>
  );
}
export const useNavigationGuard = () => useContext(Guard);
