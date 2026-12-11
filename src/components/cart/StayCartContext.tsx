"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";

export const MAX_STAY_CART_SUITES = 4;
const STORAGE_KEY = "pender_silk_stay_cart_v1";

export interface StayCartSuite {
  id: string;
  slug?: string;
  name: string;
  category?: string;
  image_url?: string;
  price_per_night: number;
  max_adults?: number;
  max_children?: number;
}

interface PersistedCartState {
  items: StayCartSuite[];
  checkIn: string;
  checkOut: string;
}

interface StayCartContextValue {
  items: StayCartSuite[];
  checkIn: string;
  checkOut: string;
  drawerOpen: boolean;
  isInCart: (roomId: string) => boolean;
  addSuite: (suite: StayCartSuite, dates?: { checkIn?: string; checkOut?: string }) => void;
  addSuiteBundle: (
    suites: StayCartSuite[],
    dates?: { checkIn?: string; checkOut?: string }
  ) => void;
  removeSuite: (roomId: string) => void;
  clearCart: () => void;
  setDates: (checkIn: string, checkOut: string) => void;
  openDrawer: () => void;
  closeDrawer: () => void;
}

const StayCartContext = createContext<StayCartContextValue | null>(null);

function readInitialCart(): PersistedCartState {
  if (typeof window === "undefined") {
    return { items: [], checkIn: "", checkOut: "" };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { items: [], checkIn: "", checkOut: "" };
    const parsed = JSON.parse(raw) as Partial<PersistedCartState>;
    return {
      items: Array.isArray(parsed.items)
        ? parsed.items.slice(0, MAX_STAY_CART_SUITES)
        : [],
      checkIn: typeof parsed.checkIn === "string" ? parsed.checkIn : "",
      checkOut: typeof parsed.checkOut === "string" ? parsed.checkOut : "",
    };
  } catch {
    return { items: [], checkIn: "", checkOut: "" };
  }
}

export function StayCartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<StayCartSuite[]>([]);
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      const initial = readInitialCart();
      setItems(initial.items);
      setCheckIn(initial.checkIn);
      setCheckOut(initial.checkOut);
      setHydrated(true);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!hydrated || typeof window === "undefined") return;
    try {
      const payload: PersistedCartState = { items, checkIn, checkOut };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [items, checkIn, checkOut, hydrated]);

  const isInCart = useCallback(
    (roomId: string) => items.some((item) => item.id === roomId),
    [items]
  );

  const addSuite = useCallback(
    (suite: StayCartSuite, dates?: { checkIn?: string; checkOut?: string }) => {
      if (dates?.checkIn) setCheckIn(dates.checkIn);
      if (dates?.checkOut) setCheckOut(dates.checkOut);

      setItems((prev) => {
        if (prev.some((i) => i.id === suite.id)) {
          toast.info(`${suite.name} is already in your Stay Cart.`);
          return prev;
        }
        if (prev.length >= MAX_STAY_CART_SUITES) {
          toast.error(
            `Online group checkout supports up to ${MAX_STAY_CART_SUITES} suites at once.`
          );
          return prev;
        }
        toast.success(`Added ${suite.name} to your Stay Cart.`);
        return [...prev, suite];
      });
      setDrawerOpen(true);
    },
    []
  );

  const addSuiteBundle = useCallback(
    (suites: StayCartSuite[], dates?: { checkIn?: string; checkOut?: string }) => {
      if (dates?.checkIn) setCheckIn(dates.checkIn);
      if (dates?.checkOut) setCheckOut(dates.checkOut);

      setItems((prev) => {
        const merged = [...prev];
        for (const s of suites) {
          if (!merged.some((m) => m.id === s.id) && merged.length < MAX_STAY_CART_SUITES) {
            merged.push(s);
          }
        }
        return merged;
      });
    },
    []
  );

  const removeSuite = useCallback((roomId: string) => {
    setItems((prev) => prev.filter((item) => item.id !== roomId));
  }, []);

  const clearCart = useCallback(() => {
    setItems([]);
  }, []);

  const setDates = useCallback((nextIn: string, nextOut: string) => {
    setCheckIn(nextIn);
    setCheckOut(nextOut);
  }, []);

  const openDrawer = useCallback(() => setDrawerOpen(true), []);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);

  const value = useMemo<StayCartContextValue>(
    () => ({
      items,
      checkIn,
      checkOut,
      drawerOpen,
      isInCart,
      addSuite,
      addSuiteBundle,
      removeSuite,
      clearCart,
      setDates,
      openDrawer,
      closeDrawer,
    }),
    [
      items,
      checkIn,
      checkOut,
      drawerOpen,
      isInCart,
      addSuite,
      addSuiteBundle,
      removeSuite,
      clearCart,
      setDates,
      openDrawer,
      closeDrawer,
    ]
  );

  return (
    <StayCartContext.Provider value={value}>
      {children}
    </StayCartContext.Provider>
  );
}

export function useStayCart() {
  const ctx = useContext(StayCartContext);
  if (!ctx) {
    throw new Error("useStayCart must be used within StayCartProvider");
  }
  return ctx;
}
