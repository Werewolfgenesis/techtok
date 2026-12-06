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
