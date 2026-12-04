"use client";

import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "cn";

export function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const active =
    href === "/cases"
      ? pathname === "/cases" || (pathname.startsWith("/cases/") && pathname !== "/cases/new")
      : pathname === href;
  return (
    <Link
      href={href as Route}
      aria-current={active ? "page" : undefined}
      className={cn("text-lg font-bold transition-colors hover:text-brand-primary", active ? "text-brand-primary" : "text-black")}
    >
      {children}
    </Link>
  );
}
