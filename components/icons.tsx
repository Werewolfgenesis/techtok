import type { ReactNode } from "react";

type IconProps = {
  size?: number;
  filled?: boolean;
};

function Svg({ size = 28, children }: { size?: number; children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      {children}
    </svg>
  );
}

export function HeartIcon({ size, filled = false }: IconProps) {
  return (
    <Svg size={size}>
      <path
        d="M12 20.2s-6.6-4.1-9.1-7.9C1.1 9.7 2.2 6.2 5.4 5.3c2.1-.6 3.9.2 4.9 1.6L12 8.6l1.7-1.7c1-1.4 2.8-2.2 4.9-1.6 3.2.9 4.3 4.4 2.5 7-2.5 3.8-9.1 7.9-9.1 7.9z"
        fill={filled ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function BookmarkIcon({ size, filled = false }: IconProps) {
  return (
    <Svg size={size}>
      <path
        d="M7 3.8h10a1.2 1.2 0 0 1 1.2 1.2V20L12 16.4 5.8 20V5A1.2 1.2 0 0 1 7 3.8z"
        fill={filled ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function ShareIcon({ size = 28 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M12 15.5V4.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M7.8 8.2 12 4l4.2 4.2" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M6 11.5v7.2A1.3 1.3 0 0 0 7.3 20h9.4a1.3 1.3 0 0 0 1.3-1.3v-7.2" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </Svg>
  );
}

export function BranchIcon({ size = 28 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M7 5v9.2a4 4 0 0 0 4 4H16" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <circle cx="7" cy="5" r="2.1" fill="currentColor" />
      <circle cx="17.2" cy="18.2" r="2.1" fill="currentColor" />
      <path d="M14.2 15.4 17.2 18.2 14.2 21" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function FeedIcon({ size = 22 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M5 10.2 12 4.5l7 5.7V19a1.2 1.2 0 0 1-1.2 1.2H15v-5.4H9v5.4H6.2A1.2 1.2 0 0 1 5 19v-8.8z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    </Svg>
  );
}

export function ProfileIcon({ size = 22 }: IconProps) {
  return (
    <Svg size={size}>
      <circle cx="12" cy="8" r="3.1" stroke="currentColor" strokeWidth="1.7" />
      <path d="M5.5 19.2c.8-3 3.2-4.6 6.5-4.6s5.7 1.6 6.5 4.6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </Svg>
  );
}

export function TopicsIcon({ size = 22 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M5 9h14M5 15h14M10 4.5 8.6 19.5M15.4 4.5 14 19.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </Svg>
  );
}

export function ChevronUpIcon({ size = 22 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M6 14.5 12 8.5l6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function ChevronDownIcon({ size = 22 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M6 9.5 12 15.5l6-6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function CheckIcon({ size = 18 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M5 12.5 9.2 16.5 19 7.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function CloseIcon({ size = 22 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  );
}

export function LogOutIcon({ size = 18 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M10 4.5H6.5A1.5 1.5 0 0 0 5 6v12a1.5 1.5 0 0 0 1.5 1.5H10" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M15 8.5 18.5 12 15 15.5M18.5 12H10" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function GoogleIcon({ size = 18 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M21.8 12.23c0-.72-.06-1.41-.18-2.08H12v3.94h5.49a4.7 4.7 0 0 1-2.04 3.08v2.56h3.3c1.93-1.78 3.05-4.4 3.05-7.5Z" fill="#4285F4" />
      <path d="M12 22c2.76 0 5.07-.91 6.76-2.47l-3.3-2.56c-.91.61-2.08.98-3.46.98-2.66 0-4.91-1.8-5.72-4.21H2.87v2.64A10.2 10.2 0 0 0 12 22Z" fill="#34A853" />
      <path d="M6.28 13.74a6.12 6.12 0 0 1 0-3.48V7.62H2.87a10.2 10.2 0 0 0 0 8.76l3.41-2.64Z" fill="#FBBC05" />
      <path d="M12 6.05c1.5 0 2.85.52 3.91 1.53l2.93-2.93C17.06 2.99 14.76 2 12 2a10.2 10.2 0 0 0-9.13 5.62l3.41 2.64C7.09 7.85 9.34 6.05 12 6.05Z" fill="#EA4335" />
    </svg>
  );
}

export function AppleIcon({ size = 18 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M16.37 12.64c-.02-2.2 1.8-3.26 1.88-3.31-1.03-1.5-2.62-1.7-3.19-1.72-1.35-.14-2.65.8-3.34.8-.69 0-1.75-.78-2.88-.76-1.48.02-2.85.86-3.61 2.19-1.54 2.68-.39 6.64 1.1 8.81.73 1.06 1.6 2.25 2.75 2.2 1.1-.04 1.52-.71 2.86-.71 1.33 0 1.71.71 2.88.69 1.19-.02 1.94-1.08 2.67-2.14.84-1.23 1.19-2.42 1.21-2.48-.03-.01-2.31-.89-2.33-3.57ZM14.17 6.17c.61-.74 1.02-1.77.91-2.8-.88.04-1.95.59-2.58 1.32-.56.65-1.06 1.7-.92 2.7.98.08 1.98-.49 2.59-1.22Z" />
    </svg>
  );
}
