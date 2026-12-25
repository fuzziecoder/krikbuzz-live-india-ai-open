interface SkeletonProps {
  className?: string;
}

export function Skeleton({ className = 'h-12 w-full' }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-2xl bg-white/[0.06] ${className}`}
    />
  );
}
