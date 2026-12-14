import { useEffect, useRef } from 'react';
import { BackHandler } from 'react-native';

/**
 * Handles Android's back gesture / button. The most recently mounted handler wins,
 * so an open overlay or sheet closes before the screen behind it reacts.
 * Return false from the handler to let the system handle it (e.g. leave the app).
 */
export function useBack(handler: () => boolean | void, enabled = true) {
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });
  useEffect(() => {
    if (!enabled) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => latest.current() !== false);
    return () => sub.remove();
  }, [enabled]);
}
