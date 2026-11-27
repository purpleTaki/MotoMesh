import { useCallback, useEffect, useRef, useState } from 'react';

interface WakeLockSentinelLike extends EventTarget {
  released: boolean;
  release: () => Promise<void>;
}

interface NavigatorWithWakeLock {
  wakeLock?: {
    request: (type: 'screen') => Promise<WakeLockSentinelLike>;
  };
}

export function useWakeLock(active: boolean) {
  const supported =
    typeof navigator !== 'undefined' &&
    Boolean((navigator as NavigatorWithWakeLock).wakeLock);

  const [keepAwakeEnabled, setKeepAwakeEnabled] = useState(true);
  const [isLocked, setIsLocked] = useState(false);

  const sentinelRef = useRef<WakeLockSentinelLike | null>(null);
  const keepAwakeRef = useRef(keepAwakeEnabled);
  const activeRef = useRef(active);

  keepAwakeRef.current = keepAwakeEnabled;
  activeRef.current = active;

  const releaseLock = useCallback(async () => {
    const sentinel = sentinelRef.current;
    sentinelRef.current = null;
    setIsLocked(false);
    if (sentinel && !sentinel.released) {
      try {
        await sentinel.release();
      } catch {
        // Ignore release errors
      }
    }
  }, []);

  const acquireLock = useCallback(async () => {
    if (!activeRef.current || !keepAwakeRef.current) return;
    const nav = navigator as NavigatorWithWakeLock;
    if (!nav.wakeLock) return;

    if (sentinelRef.current && !sentinelRef.current.released) {
      setIsLocked(true);
      return;
    }

    try {
      const sentinel = await nav.wakeLock.request('screen');
      sentinelRef.current = sentinel;
      setIsLocked(true);

      sentinel.addEventListener('release', () => {
        if (sentinelRef.current === sentinel) {
          sentinelRef.current = null;
          setIsLocked(false);
        }
      });
    } catch {
      setIsLocked(false);
    }
  }, []);

  useEffect(() => {
    if (active && keepAwakeEnabled) {
      acquireLock();
    } else {
      releaseLock();
    }

    return () => {
      releaseLock();
    };
  }, [active, keepAwakeEnabled, acquireLock, releaseLock]);

  useEffect(() => {
    if (!active) return;

    const handleVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        activeRef.current &&
        keepAwakeRef.current
      ) {
        acquireLock();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [active, acquireLock]);

  const toggleKeepAwake = useCallback(() => {
    setKeepAwakeEnabled((prev) => !prev);
  }, []);

  return {
    supported,
    keepAwakeEnabled,
    isLocked,
    toggleKeepAwake,
  };
}
