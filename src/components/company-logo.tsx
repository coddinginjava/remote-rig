interface CompanyLogoProps {
  companyName: string;
  size?: "sm" | "md" | "lg";
}

function getSizeClasses(size: "sm" | "md" | "lg"): string {
  switch (size) {
    case "lg":
      return "h-9 w-9";
    case "md":
      return "h-6 w-6";
    case "sm":
    default:
      return "h-5 w-5";
  }
}

export function RemoteRigMark({
  size = "sm",
  spinning = false,
}: {
  size?: "sm" | "md" | "lg";
  spinning?: boolean;
}) {
  const dims = getSizeClasses(size);
  return (
    <span
      title="RemoteRig Expert"
      className={`inline-flex items-center justify-center shrink-0 rounded-[4px] border border-[var(--border-strong)] bg-[#0A0A0A] text-[#F5F5F5] p-0.5 ${dims}`}
    >
      <svg
        viewBox="0 0 32 32"
        fill="none"
        aria-label="RemoteRig logo"
        className="w-full h-full"
      >
        <g
          className={spinning ? "origin-center animate-[spin_10s_linear_infinite]" : ""}
          style={{ transformOrigin: "16px 16px" }}
        >
          <circle
            cx="16"
            cy="16"
            r="10"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeDasharray="3.2 3.2"
            strokeLinecap="round"
          />
        </g>
        <circle cx="16" cy="16" r="3.8" fill="#D71921" />
      </svg>
    </span>
  );
}

export function CompanyLogo({ companyName, size = "sm" }: CompanyLogoProps) {
  const normalized = companyName.trim().toLowerCase();
  const dims = getSizeClasses(size);

  if (normalized.includes("remoterig")) {
    return <RemoteRigMark size={size} spinning />;
  }

  if (normalized.includes("shell")) {
    return (
      <span
        title="Shell"
        className={`inline-flex items-center justify-center shrink-0 rounded-[3px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5 ${dims}`}
      >
        <svg
          viewBox="0 0 32 32"
          fill="none"
          aria-label="Shell logo"
          className="w-full h-full"
        >
          <path
            d="M16 4C9.4 4 4.5 9.2 4.5 15.8c0 3.7 1.8 7 4.7 9.1l1.8 2.6h10l1.8-2.6c2.9-2.1 4.7-5.4 4.7-9.1C27.5 9.2 22.6 4 16 4Z"
            fill="#FBCE07"
            stroke="#DD1D21"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <path
            d="M16 6.5V25M11.5 7.5L14 25M20.5 7.5L18 25M7.5 11L12.2 24.5M24.5 11L19.8 24.5"
            stroke="#DD1D21"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      </span>
    );
  }

  if (normalized === "bp" || normalized.startsWith("bp ") || normalized.includes(" bp")) {
    return (
      <span
        title="BP"
        className={`inline-flex items-center justify-center shrink-0 rounded-[3px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5 ${dims}`}
      >
        <svg
          viewBox="0 0 32 32"
          fill="none"
          aria-label="BP logo"
          className="w-full h-full"
        >
          {/* Outer Helios Rosette */}
          <circle cx="16" cy="16" r="12.5" fill="#007A33" />
          <path
            d="M16 4.5L18.4 10.5L24.5 8.2L21.5 13.8L27.5 16L21.5 18.2L24.5 23.8L18.4 21.5L16 27.5L13.6 21.5L7.5 23.8L10.5 18.2L4.5 16L10.5 13.8L7.5 8.2L13.6 10.5L16 4.5Z"
            fill="#6CC24A"
          />
          <path
            d="M16 8.5L17.6 12.6L21.8 11.2L19.8 14.8L23.5 16L19.8 17.2L21.8 20.8L17.6 19.4L16 23.5L14.4 19.4L10.2 20.8L12.2 17.2L8.5 16L12.2 14.8L10.2 11.2L14.4 12.6L16 8.5Z"
            fill="#FFE600"
          />
          <circle cx="16" cy="16" r="3.4" fill="#FFFFFF" />
        </svg>
      </span>
    );
  }

  const initial = companyName.trim().slice(0, 2).toUpperCase() || "RR";
  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 rounded-[3px] border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] font-mono-tech text-[10px] font-medium text-[var(--ink-primary)] ${dims}`}
    >
      {initial}
    </span>
  );
}
