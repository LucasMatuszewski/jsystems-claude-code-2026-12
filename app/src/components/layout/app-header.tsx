import Image from "next/image";
import Link from "next/link";
import { getConfig } from "@/server/config";
import { NavLink } from "./nav-link";

export function AppHeader() {
  const { businessDate } = getConfig();
  return (
    <header className="flex items-center justify-between rounded-[20px] bg-white px-8 py-4 shadow-[0_4px_20px_rgba(0,0,0,0.08)]">
      <div className="flex items-center gap-10">
        <Link href="/cases" aria-label="Strona główna">
          <Image src="/logo.svg" alt="JSystems" width={207} height={65} priority />
        </Link>
        <nav aria-label="Nawigacja główna" className="flex items-center gap-8">
          <NavLink href="/cases">Sprawy</NavLink>
          <NavLink href="/cases/new">Nowa sprawa</NavLink>
          <NavLink href="/analytics">Analityka</NavLink>
          <NavLink href="/stats/overrides">Statystyki nadpisań</NavLink>
        </nav>
      </div>
      <p className="text-sm font-medium text-[#333333]">Data biznesowa: {businessDate}</p>
    </header>
  );
}
