import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import Lenis from "lenis";
import { usePreferences } from "../utils/preferences";

const SCROLL_AREAS = [
  ".store-page", ".game-details-scroll", ".search-page-scroll", ".profile-page",
  ".community-page", ".community-main-view", ".community-feed-scroll", ".live-page",
  ".settings-main", ".library-main-scroll", ".library-panel-list", ".launcher-page",
].join(", ");

export default function SmoothScroll({ rootSelector = "#root" }) {
  const { pathname } = useLocation();
  const { reduceMotion } = usePreferences();
  useEffect(() => {
    if (reduceMotion) return;
    const root = document.querySelector(rootSelector);
    if (!root) return;
    const instances = new Map();
    const dirty = new Set();
    let frame = 0;
    const reconcile = () => {
      frame = 0;
      const areas = new Set(root.querySelectorAll(SCROLL_AREAS));
      for (const [area, instance] of instances) {
        if (!areas.has(area) || !area.isConnected) {
          instance.destroy();
          instances.delete(area);
        }
      }
      for (const area of areas) {
        if (!instances.has(area)) {
          instances.set(area, new Lenis({
            wrapper: area,
            content: area,
            eventsTarget: area,
            autoRaf: true,
            allowNestedScroll: true,
            respectReducedMotion: true,
            lerp: 0.13,
            syncTouch: false,
          }));
        } else if (dirty.has(area)) {
          instances.get(area).resize();
        }
      }
      dirty.clear();
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(reconcile); };
    const observer = new MutationObserver((records) => {
      let changedAreas = false;
      for (const record of records) {
        for (const area of instances.keys()) if (area.contains(record.target)) dirty.add(area);
        for (const node of [...record.addedNodes, ...record.removedNodes]) {
          if (node instanceof Element && (node.matches(SCROLL_AREAS) || node.querySelector(SCROLL_AREAS))) changedAreas = true;
        }
      }
      if (changedAreas || dirty.size) schedule();
    });
    observer.observe(root, { childList: true, subtree: true });
    const onLoad = (event) => { for (const area of instances.keys()) if (area.contains(event.target)) dirty.add(area); if (dirty.size) schedule(); };
    root.addEventListener("load", onLoad, true);
    reconcile();
    return () => {
      observer.disconnect();
      root.removeEventListener("load", onLoad, true);
      if (frame) cancelAnimationFrame(frame);
      for (const instance of instances.values()) instance.destroy();
    };
  }, [pathname, reduceMotion, rootSelector]);
  return null;
}
