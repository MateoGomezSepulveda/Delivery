import React from 'react';
import { cn } from '@/utils/cn';

export function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'animate-pulse rounded-xl bg-slate-200/80 dark:bg-slate-800/80',
        className,
      )}
      {...props}
    />
  );
}

export function ProductCardSkeleton() {
  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 sm:p-4 space-y-2.5 sm:space-y-3 shadow-card">
      <Skeleton className="aspect-[4/3] w-full rounded-xl" />
      <div className="flex items-center justify-between gap-2 pt-1">
        <Skeleton className="h-4 w-16 sm:w-20 rounded-full" />
        <Skeleton className="hidden sm:block h-4 w-14 rounded-full" />
      </div>
      <Skeleton className="h-4 sm:h-5 w-4/5" />
      <Skeleton className="hidden sm:block h-3.5 w-full" />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2">
        <Skeleton className="h-5 sm:h-6 w-20 sm:w-24" />
        <Skeleton className="h-8 sm:h-9 w-full sm:w-28 rounded-xl" />
      </div>
    </div>
  );
}
