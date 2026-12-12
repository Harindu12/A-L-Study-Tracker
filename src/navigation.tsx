import React, { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from 'react';

export type Tab = 'home' | 'calendar' | 'stats' | 'revisit' | 'lessons';

const TAB_ORDER: Tab[] = ['home', 'calendar', 'lessons', 'revisit', 'stats'];

function computeTabDirection(fromTab: Tab, toTab: Tab): 1 | -1 {
  const fromIdx = TAB_ORDER.indexOf(fromTab);
  const toIdx = TAB_ORDER.indexOf(toTab);
  if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return 1;
  return toIdx > fromIdx ? 1 : -1;
}

export interface HistoryNavState {
  appletNavId: string;
  tab: Tab;
  subjectId: string | null;
  revisitLessonId: string | null;
  overlay: string | null;
  overlayData?: any;
  depth: number;
}

interface NavigationContextType {
  tab: Tab;
  tabDirection: 1 | -1;
  setTab: (tab: Tab) => void;
  activeSubjectId: string | null;
  openSubject: (subjectId: string) => void;
  closeSubject: () => void;
  activeRevisitLessonId: string | null;
  openRevisitLesson: (lessonId: string) => void;
  closeRevisitLesson: () => void;
  activeOverlay: string | null;
  overlayData: any;
  openOverlay: (overlay: string, data?: any) => void;
  openTabOverlay: (targetTab: Tab, overlay: string, data?: any) => void;
  closeOverlay: () => void;
  goBack: () => void;
  isPopping: boolean;
}

const NavigationContext = createContext<NavigationContextType | null>(null);

const APPLET_NAV_ID = 'study-app-nav';

export const NavigationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [navState, setNavState] = useState<HistoryNavState>(() => {
    const raw = window.history.state as HistoryNavState | null;
    if (raw && raw.appletNavId === APPLET_NAV_ID) {
      return {
        ...raw,
        subjectId: raw.subjectId ?? null,
        revisitLessonId: raw.revisitLessonId ?? null,
      };
    }
    return {
      appletNavId: APPLET_NAV_ID,
      tab: 'home',
      subjectId: null,
      revisitLessonId: null,
      overlay: null,
      overlayData: null,
      depth: 0,
    };
  });

  const [tabDirection, setTabDirection] = useState<1 | -1>(1);
  const [isPopping, setIsPopping] = useState(false);

  const navStateRef = useRef<HistoryNavState>(navState);
  navStateRef.current = navState;

  const isPoppingRef = useRef(false);

  useEffect(() => {
    // Replace initial state if not tagged with our ID
    const raw = window.history.state as HistoryNavState | null;
    if (!raw || raw.appletNavId !== APPLET_NAV_ID) {
      const initial: HistoryNavState = {
        appletNavId: APPLET_NAV_ID,
        tab: 'home',
        subjectId: null,
        revisitLessonId: null,
        overlay: null,
        overlayData: null,
        depth: 0,
      };
      window.history.replaceState(initial, '');
    }

    const handlePopState = (event: PopStateEvent) => {
      isPoppingRef.current = true;
      setIsPopping(true);
      const prevTab = navStateRef.current.tab;
      const state = event.state as HistoryNavState | null;

      if (state && state.appletNavId === APPLET_NAV_ID) {
        if (state.tab !== prevTab) {
          setTabDirection(computeTabDirection(prevTab, state.tab));
        }
        const normalizedState: HistoryNavState = {
          ...state,
          subjectId: state.subjectId ?? null,
          revisitLessonId: state.revisitLessonId ?? null,
        };
        navStateRef.current = normalizedState;
        setNavState(normalizedState);
      } else {
        if ('home' !== prevTab) {
          setTabDirection(computeTabDirection(prevTab, 'home'));
        }
        const rootState: HistoryNavState = {
          appletNavId: APPLET_NAV_ID,
          tab: 'home',
          subjectId: null,
          revisitLessonId: null,
          overlay: null,
          overlayData: null,
          depth: 0,
        };
        navStateRef.current = rootState;
        setNavState(rootState);
      }

      // If any input or form element is focused, blur it so virtual keyboard and inline cursor dismiss
      if (document.activeElement && typeof (document.activeElement as HTMLElement).blur === 'function') {
        (document.activeElement as HTMLElement).blur();
      }

      // Reset popping flag after current event loop settles
      setTimeout(() => {
        isPoppingRef.current = false;
        setIsPopping(false);
      }, 100);
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const setTab = useCallback((newTab: Tab) => {
    const current = navStateRef.current;
    if (
      current.tab === newTab &&
      current.subjectId === null &&
      current.revisitLessonId === null &&
      current.overlay === null
    ) {
      return;
    }

    if (newTab !== current.tab) {
      setTabDirection(computeTabDirection(current.tab, newTab));
    }

    const next: HistoryNavState = {
      appletNavId: APPLET_NAV_ID,
      tab: newTab,
      subjectId: null,
      revisitLessonId: null,
      overlay: null,
      overlayData: null,
      depth: current.depth + 1,
    };

    window.history.pushState(next, '');
    navStateRef.current = next;
    setNavState(next);
  }, []);

  const openSubject = useCallback((subjectId: string) => {
    const current = navStateRef.current;
    if (current.tab === 'lessons' && current.subjectId === subjectId && current.overlay === null) {
      return;
    }

    if (current.tab !== 'lessons') {
      setTabDirection(computeTabDirection(current.tab, 'lessons'));
    }

    const next: HistoryNavState = {
      appletNavId: APPLET_NAV_ID,
      tab: 'lessons',
      subjectId,
      revisitLessonId: null,
      overlay: null,
      overlayData: null,
      depth: current.depth + 1,
    };

    window.history.pushState(next, '');
    navStateRef.current = next;
    setNavState(next);
  }, []);

  const closeSubject = useCallback(() => {
    const current = navStateRef.current;
    if (current.subjectId === null) return;

    if (!isPoppingRef.current && current.depth > 0) {
      const steps = current.overlay ? 2 : 1;
      const next: HistoryNavState = {
        ...current,
        subjectId: null,
        overlay: null,
        overlayData: null,
        depth: Math.max(0, current.depth - steps),
      };
      navStateRef.current = next;
      setNavState(next);
      if (steps === 2 && current.depth >= 2) {
        window.history.go(-2);
      } else {
        window.history.back();
      }
    } else {
      const next: HistoryNavState = {
        ...current,
        subjectId: null,
        overlay: null,
        overlayData: null,
      };
      navStateRef.current = next;
      setNavState(next);
      window.history.replaceState(next, '');
    }
  }, []);

  const openRevisitLesson = useCallback((lessonId: string) => {
    const current = navStateRef.current;
    if (
      current.tab === 'revisit' &&
      current.revisitLessonId === lessonId &&
      current.overlay === null
    ) {
      return;
    }

    if (current.tab !== 'revisit') {
      setTabDirection(computeTabDirection(current.tab, 'revisit'));
    }

    const next: HistoryNavState = {
      appletNavId: APPLET_NAV_ID,
      tab: 'revisit',
      subjectId: null,
      revisitLessonId: lessonId,
      overlay: null,
      overlayData: null,
      depth: current.depth + 1,
    };

    window.history.pushState(next, '');
    navStateRef.current = next;
    setNavState(next);
  }, []);

  const closeRevisitLesson = useCallback(() => {
    const current = navStateRef.current;
    if (current.revisitLessonId === null) return;

    if (!isPoppingRef.current && current.depth > 0) {
      const steps = current.overlay ? 2 : 1;
      const next: HistoryNavState = {
        ...current,
        revisitLessonId: null,
        overlay: null,
        overlayData: null,
        depth: Math.max(0, current.depth - steps),
      };
      navStateRef.current = next;
      setNavState(next);
      if (steps === 2 && current.depth >= 2) {
        window.history.go(-2);
      } else {
        window.history.back();
      }
    } else {
      const next: HistoryNavState = {
        ...current,
        revisitLessonId: null,
        overlay: null,
        overlayData: null,
      };
      navStateRef.current = next;
      setNavState(next);
      window.history.replaceState(next, '');
    }
  }, []);

  const openOverlay = useCallback((overlay: string, data?: any) => {
    const current = navStateRef.current;
    if (current.overlay === overlay) return;

    const next: HistoryNavState = {
      ...current,
      overlay,
      overlayData: data !== undefined ? data : null,
      depth: current.overlay ? current.depth : current.depth + 1,
    };

    // If an overlay was already open, replace current entry; otherwise push a new one
    if (current.overlay) {
      window.history.replaceState(next, '');
    } else {
      window.history.pushState(next, '');
    }
    navStateRef.current = next;
    setNavState(next);
  }, []);

  const openTabOverlay = useCallback((targetTab: Tab, overlay: string, data?: any) => {
    const current = navStateRef.current;
    if (targetTab !== current.tab) {
      setTabDirection(computeTabDirection(current.tab, targetTab));
    }
    const next: HistoryNavState = {
      appletNavId: APPLET_NAV_ID,
      tab: targetTab,
      subjectId: null,
      revisitLessonId: null,
      overlay,
      overlayData: data !== undefined ? data : null,
      depth: current.overlay ? current.depth : current.depth + 1,
    };

    if (current.overlay) {
      window.history.replaceState(next, '');
    } else {
      window.history.pushState(next, '');
    }
    navStateRef.current = next;
    setNavState(next);
  }, []);

  const closeOverlay = useCallback(() => {
    const current = navStateRef.current;
    if (current.overlay === null) return;

    if (!isPoppingRef.current && current.depth > 0) {
      const next: HistoryNavState = {
        ...current,
        overlay: null,
        overlayData: null,
        depth: Math.max(0, current.depth - 1),
      };
      navStateRef.current = next;
      setNavState(next);
      window.history.back();
    } else {
      const next: HistoryNavState = {
        ...current,
        overlay: null,
        overlayData: null,
      };
      navStateRef.current = next;
      setNavState(next);
      window.history.replaceState(next, '');
    }
  }, []);

  const goBack = useCallback(() => {
    window.history.back();
  }, []);

  const contextValue = useMemo<NavigationContextType>(
    () => ({
      tab: navState.tab,
      tabDirection,
      setTab,
      activeSubjectId: navState.subjectId,
      openSubject,
      closeSubject,
      activeRevisitLessonId: navState.revisitLessonId,
      openRevisitLesson,
      closeRevisitLesson,
      activeOverlay: navState.overlay,
      overlayData: navState.overlayData,
      openOverlay,
      openTabOverlay,
      closeOverlay,
      goBack,
      isPopping,
    }),
    [
      navState.tab,
      tabDirection,
      setTab,
      navState.subjectId,
      openSubject,
      closeSubject,
      navState.revisitLessonId,
      openRevisitLesson,
      closeRevisitLesson,
      navState.overlay,
      navState.overlayData,
      openOverlay,
      openTabOverlay,
      closeOverlay,
      goBack,
      isPopping,
    ]
  );

  return (
    <NavigationContext.Provider value={contextValue}>
      {children}
    </NavigationContext.Provider>
  );
};

export const useNavigation = () => {
  const context = useContext(NavigationContext);
  if (!context) {
    throw new Error('useNavigation must be used within a NavigationProvider');
  }
  return context;
};
