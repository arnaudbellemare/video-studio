// Line icons drawn for this app: 24-unit grid, 1.75 stroke, round caps.
import type { ReactNode } from "react";

const icon = (children: ReactNode) => ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

export const Sparkle = icon(<><path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9z" /><path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" /></>);
export const Frame = icon(<><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><path d="M3.5 15l4.5-4 4 3.5 3-2.5 5.5 4.5" /><circle cx="15.5" cy="9" r="1.5" /></>);
export const Film = icon(<><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M10 9.2v5.6l4.6-2.8z" /></>);
export const Note = icon(<><path d="M9 18V6.5l10-2v11.5" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="16.5" cy="16" r="2.5" /></>);
export const Text = icon(<><rect x="3.5" y="5" width="17" height="14" rx="3" /><path d="M7.5 10.5h4M7.5 14h9M14 10.5h2.5" /></>);
export const Upload = icon(<><path d="M12 15.5V4.5M7.5 9L12 4.5 16.5 9" /><path d="M4.5 15.5v2.5a2 2 0 002 2h11a2 2 0 002-2v-2.5" /></>);
export const Play = icon(<path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none" />);
export const Pause = icon(<><rect x="7" y="5.5" width="3.5" height="13" rx="1" fill="currentColor" stroke="none" /><rect x="13.5" y="5.5" width="3.5" height="13" rx="1" fill="currentColor" stroke="none" /></>);
export const Back5 = icon(<><path d="M4.5 12a7.5 7.5 0 107.5-7.5H9" /><path d="M11 2.5L8.5 4.5 11 6.5" /><text x="12" y="15.5" fontSize="7" textAnchor="middle" fill="currentColor" stroke="none">5</text></>);
export const Fwd5 = icon(<><path d="M19.5 12A7.5 7.5 0 1112 4.5h3" /><path d="M13 2.5l2.5 2-2.5 2" /><text x="12" y="15.5" fontSize="7" textAnchor="middle" fill="currentColor" stroke="none">5</text></>);
export const Scissors = icon(<><circle cx="6" cy="7" r="2.5" /><circle cx="6" cy="17" r="2.5" /><path d="M8 8.5L19.5 17M8 15.5L19.5 7" /></>);
export const Undo = icon(<><path d="M9 7L4.5 11.5 9 16" /><path d="M4.5 11.5h10a5 5 0 010 10H12" /></>);
export const Redo = icon(<><path d="M15 7l4.5 4.5L15 16" /><path d="M19.5 11.5h-10a5 5 0 000 10H12" /></>);
export const Export = icon(<><path d="M12 14.5V4.5M8 8.5l4-4 4 4" /><rect x="4.5" y="12" width="15" height="8" rx="2.5" /></>);
export const Panel = icon(<><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><path d="M9 4.5v15" /></>);
export const Layers = icon(<><path d="M12 4l8.5 4.5L12 13 3.5 8.5z" /><path d="M3.5 12.5L12 17l8.5-4.5" /></>);
export const Trash = icon(<><path d="M5 7h14M10 7V5h4v2M7 7l1 12.5h8L17 7" /></>);
export const Plus = icon(<path d="M12 5v14M5 12h14" />);
export const Check = icon(<path d="M5 12.5l4.5 4.5L19 7.5" />);
export const Close = icon(<path d="M6 6l12 12M18 6L6 18" />);
export const Fit = icon(<><path d="M4.5 9V5.5a1 1 0 011-1H9M15 4.5h3.5a1 1 0 011 1V9M19.5 15v3.5a1 1 0 01-1 1H15M9 19.5H5.5a1 1 0 01-1-1V15" /></>);
export const Coins = icon(<><ellipse cx="12" cy="7" rx="6.5" ry="2.8" /><path d="M5.5 7v5c0 1.5 2.9 2.8 6.5 2.8s6.5-1.3 6.5-2.8V7" /><path d="M5.5 12v5c0 1.5 2.9 2.8 6.5 2.8s6.5-1.3 6.5-2.8v-5" /></>);
export const Redo2 = icon(<><path d="M20 11.5A8 8 0 104.5 14" /><path d="M20 5v6.5h-6.5" /></>);
export const Logo = ({ size = 26 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
    <rect x="1" y="1" width="26" height="26" rx="7" fill="#1d6fe8" />
    <path d="M7 9.5h14M7 9.5v9a1.5 1.5 0 001.5 1.5H19.5A1.5 1.5 0 0021 18.5v-9" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" />
    <path d="M12.3 12.6v4.6l3.9-2.3z" fill="#fff" />
  </svg>
);
