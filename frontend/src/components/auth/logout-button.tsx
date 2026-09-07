"use client";

import { LogOut } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { getBrowserClient } from "@/lib/supabase/browser";

type LogoutButtonProps = {
  onSignedOut?: () => void;
};

export function LogoutButton({ onSignedOut }: LogoutButtonProps) {
  const [pending, setPending] = useState(false);

  async function handleLogout() {
    if (pending) return;
    setPending(true);
    const supabase = getBrowserClient();
    await supabase.auth.signOut();
    setPending(false);
    onSignedOut?.();
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={handleLogout}
    >
      <LogOut aria-hidden="true" />
      {pending ? "Signing out…" : "Logout"}
    </Button>
  );
}