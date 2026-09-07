"use client";

import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { getBrowserClient } from "@/lib/supabase/browser";

type AuthGuardProps = {
  children: ReactNode;
  onUnauthenticated?: () => void;
  loadingFallback?: ReactNode;
};

/**
 * Client-side route guard. Shows a loading state while the session resolves,
 * renders `children` for authenticated users, and redirects unauthenticated
 * users to /login.
 */
export function AuthGuard({
  children,
  onUnauthenticated,
  loadingFallback,
}: AuthGuardProps) {
  const router = useRouter();
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);

  function handleUnauthenticated() {
    if (onUnauthenticated) {
      onUnauthenticated();
      return;
    }
    router.replace("/login");
  }

  useEffect(() => {
    let cancelled = false;
    const supabase = getBrowserClient();

    async function resolveSession() {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (cancelled) return;
      setAuthenticated(Boolean(session));
      if (!session) handleUnauthenticated();
    }

    void resolveSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(
      (_event: AuthChangeEvent, session: Session | null) => {
        if (cancelled) return;
        setAuthenticated(Boolean(session));
        if (!session) handleUnauthenticated();
      }
    );

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (authenticated === null) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <div className="w-full max-w-md space-y-3">
          <Skeleton className="h-8 w-1/2" />
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-10 w-full" />
        </div>
      </div>
    );
  }

  if (!authenticated) {
    return <>{loadingFallback ?? null}</>;
  }

  return <>{children}</>;
}