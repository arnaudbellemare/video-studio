// Editor state with undo/redo: every change to the project goes through `edit`, which keeps a bounded history.
// Playback position and selection are not history; they live beside it.
import { useCallback, useEffect, useReducer } from "react";
import { newProject, type Project } from "./project.ts";

type History = { past: Project[]; present: Project; future: Project[] };
type Action = { type: "edit"; change: (p: Project) => Project; merge?: boolean } | { type: "undo" } | { type: "redo" } | { type: "replace"; project: Project };

const LIMIT = 100;
const SAVE_KEY = "slopacc.project";

/** The project saved in this browser, if any (storage can be missing or refuse; then a new project). */
function savedProject(): Project {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    const saved = raw ? (JSON.parse(raw) as Project) : null;
    if (saved && Array.isArray(saved.clips) && saved.background) return { ...newProject(), ...saved };
  } catch {
    // A corrupt or unreadable save starts fresh.
  }
  return newProject();
}

function reducer(state: History, action: Action): History {
  switch (action.type) {
    case "edit": {
      const next = action.change(state.present);
      if (next === state.present) return state;
      // Merged edits (a slider being dragged) replace the newest step instead of adding one.
      const past = action.merge && state.past.length ? state.past : [...state.past, state.present].slice(-LIMIT);
      return { past, present: next, future: [] };
    }
    case "undo":
      return state.past.length ? { past: state.past.slice(0, -1), present: state.past.at(-1) as Project, future: [state.present, ...state.future] } : state;
    case "redo":
      return state.future.length ? { past: [...state.past, state.present], present: state.future[0], future: state.future.slice(1) } : state;
    case "replace":
      return { past: [], present: action.project, future: [] };
  }
}

export function useProject() {
  const [state, dispatch] = useReducer(reducer, undefined, () => ({ past: [], present: savedProject(), future: [] }));
  // Autosave, a moment after the last change.
  useEffect(() => {
    const timer = setTimeout(() => {
      try { localStorage.setItem(SAVE_KEY, JSON.stringify(state.present)); } catch { /* storage full or refused */ }
    }, 400);
    return () => clearTimeout(timer);
  }, [state.present]);
  const edit = useCallback((change: (p: Project) => Project, merge = false) => dispatch({ type: "edit", change, merge }), []);
  const undo = useCallback(() => dispatch({ type: "undo" }), []);
  const redo = useCallback(() => dispatch({ type: "redo" }), []);
  const replace = useCallback((project: Project) => dispatch({ type: "replace", project }), []);
  return { project: state.present, edit, undo, redo, replace, canUndo: state.past.length > 0, canRedo: state.future.length > 0 };
}

export const uid = () => Math.random().toString(36).slice(2, 10);
