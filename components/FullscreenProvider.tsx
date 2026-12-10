"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

export const STORAGE_SCREEN_MAXIMIZED = "mulebi:screen-maximized:v1";

type FullscreenDoc = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
  webkitFullscreenEnabled?: boolean;
};

type FullscreenEl = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

type FullscreenContextValue = {
  isMaximized: boolean;
  isNativeFullscreen: boolean;
  canNativeFullscreen: boolean;
  toggleMaximize: () => Promise<void>;
  setMaximized: (next: boolean) => Promise<void>;
};

const FullscreenContext = createContext<FullscreenContextValue | undefined>(
  undefined
);

export function getNativeFullscreenElement(
  doc: Document | null | undefined
): Element | null {
  if (!doc) return null;
  const fsDoc = doc as FullscreenDoc;
  return fsDoc.fullscreenElement ?? fsDoc.webkitFullscreenElement ?? null;
}

export function isNativeFullscreenSupported(
  doc: Document | null | undefined
): boolean {
  if (!doc) return false;
  const fsDoc = doc as FullscreenDoc;
  const root = doc.documentElement as FullscreenEl | null;
  const enabled = fsDoc.fullscreenEnabled ?? fsDoc.webkitFullscreenEnabled;
  if (enabled === false) return false;
  return Boolean(root?.requestFullscreen || root?.webkitRequestFullscreen);
}

export function applyMaximizedClassToDom(maximized: boolean) {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("screen-maximized", maximized);
}

function readStoredMaximized(): boolean {
  try {
    return localStorage.getItem(STORAGE_SCREEN_MAXIMIZED) === "1";
  } catch {
    return false;
  }
}

function writeStoredMaximized(value: boolean) {
  try {
    if (value) {
      localStorage.setItem(STORAGE_SCREEN_MAXIMIZED, "1");
    } else {
      localStorage.removeItem(STORAGE_SCREEN_MAXIMIZED);
    }
  } catch {
    // Ignora indisponibilidade de localStorage
  }
}

async function enterNativeFullscreen(): Promise<boolean> {
  if (typeof document === "undefined") return false;
  if (getNativeFullscreenElement(document)) return true;
  const root = document.documentElement as FullscreenEl;
  try {
    if (typeof root.requestFullscreen === "function") {
      await root.requestFullscreen({ navigationUI: "hide" });
      return true;
    }
    if (typeof root.webkitRequestFullscreen === "function") {
      await root.webkitRequestFullscreen();
      return true;
    }
  } catch {
    // Ambientes em iframe ou navegadores móveis restritos podem bloquear Fullscreen API nativa;
    // a expansão total de largura/área útil continua ativa normalmente.
  }
  return false;
}

async function leaveNativeFullscreen(): Promise<void> {
  if (typeof document === "undefined") return;
  if (!getNativeFullscreenElement(document)) return;
  const fsDoc = document as FullscreenDoc;
  try {
    if (typeof fsDoc.exitFullscreen === "function") {
      await fsDoc.exitFullscreen();
    } else if (typeof fsDoc.webkitExitFullscreen === "function") {
      await fsDoc.webkitExitFullscreen();
    }
  } catch {
    // Ignora erros ao sair de fullscreen
  }
}

export function FullscreenProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [isMaximized, setIsMaximizedState] = useState(false);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [canNativeFullscreen, setCanNativeFullscreen] = useState(false);
  const wasNativeRef = useRef(false);

  useEffect(() => {
    let active = true;
    const frameId = window.requestAnimationFrame(() => {
      if (!active) return;
      const nativeNow = Boolean(getNativeFullscreenElement(document));
      wasNativeRef.current = nativeNow;
      setIsNativeFullscreen(nativeNow);
      setCanNativeFullscreen(isNativeFullscreenSupported(document));

      const initialMaximized = nativeNow || readStoredMaximized();
      setIsMaximizedState(initialMaximized);
      applyMaximizedClassToDom(initialMaximized);
    });

    const handleFullscreenChange = () => {
      const nativeNow = Boolean(getNativeFullscreenElement(document));
      const exitedNative = wasNativeRef.current && !nativeNow;
      wasNativeRef.current = nativeNow;
      setIsNativeFullscreen(nativeNow);

      if (nativeNow) {
        setIsMaximizedState(true);
        applyMaximizedClassToDom(true);
        writeStoredMaximized(true);
      } else if (exitedNative) {
        setIsMaximizedState(false);
        applyMaximizedClassToDom(false);
        writeStoredMaximized(false);
      }
    };

    document.addEventListener("fullscreenchange", handleFullscreenChange);
    document.addEventListener("webkitfullscreenchange", handleFullscreenChange);

    return () => {
      active = false;
      window.cancelAnimationFrame(frameId);
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      document.removeEventListener(
        "webkitfullscreenchange",
        handleFullscreenChange
      );
    };
  }, []);

  const setMaximized = useCallback(async (next: boolean) => {
    setIsMaximizedState(next);
    applyMaximizedClassToDom(next);
    writeStoredMaximized(next);

    if (next) {
      const entered = await enterNativeFullscreen();
      if (entered) {
        wasNativeRef.current = true;
        setIsNativeFullscreen(true);
      }
    } else {
      await leaveNativeFullscreen();
      wasNativeRef.current = false;
      setIsNativeFullscreen(false);
    }
  }, []);

  const toggleMaximize = useCallback(async () => {
    await setMaximized(!isMaximized);
  }, [isMaximized, setMaximized]);

  return (
    <FullscreenContext.Provider
      value={{
        isMaximized,
        isNativeFullscreen,
        canNativeFullscreen,
        toggleMaximize,
        setMaximized,
      }}
    >
      {children}
    </FullscreenContext.Provider>
  );
}

export function useFullscreen(): FullscreenContextValue {
  const ctx = useContext(FullscreenContext);
  if (!ctx) {
    throw new Error("useFullscreen deve ser usado dentro de FullscreenProvider");
  }
  return ctx;
}
