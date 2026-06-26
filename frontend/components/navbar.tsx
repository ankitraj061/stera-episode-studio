"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Film, LogOut } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { Button } from "./ui";

export function Navbar() {
  const { token, logout } = useAuth();
  const router = useRouter();

  if (!token) return null;

  return (
    <header className="sticky top-0 z-20 border-b border-border bg-canvas/80 backdrop-blur-xl">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
        <Link href="/recordings" className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-accent to-accent-glow shadow-lg shadow-accent/30">
            <Film className="h-4.5 w-4.5 text-white" />
          </div>
          <span className="text-sm font-semibold tracking-tight text-white">
            Stera Episode Studio
          </span>
        </Link>
        <Button
          variant="ghost"
          onClick={() => {
            logout();
            router.push("/login");
          }}
        >
          <LogOut className="h-4 w-4" />
          Sign out
        </Button>
      </div>
    </header>
  );
}
