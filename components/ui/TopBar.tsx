"use client";

import { Suspense, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, Settings } from "lucide-react";
import { resolveNav } from "@/lib/navigation";

/** Sider hvor man ikke vil tilbage til (formularer): tilbage går da til oversiden i stedet */
const FORM_PAGE = /\/(new|edit)$/;

function Bar() {
  const pathname = usePathname();
  const search = useSearchParams();
  const router = useRouter();
  const nav = resolveNav(pathname, search);
  const isDeep = nav.parent !== null;

  // Huskeliste over de sider man har besøgt i denne omgang, så "Tilbage" kan gå
  // præcis ét skridt tilbage (som telefonens tilbage-knap).
  const key = pathname + (search.toString() ? `?${search.toString()}` : "");
  const stack = useRef<string[]>([]);
  useEffect(() => {
    const s = stack.current;
    if (s[s.length - 1] === key) return;
    if (s.length >= 2 && s[s.length - 2] === key) s.pop();   // vi gik tilbage
    else s.push(key);
  }, [key]);

  function goBack() {
    const s = stack.current;
    const previous = s.length >= 2 ? s[s.length - 2] : null;
    const previousPath = previous?.split("?")[0] ?? "";
    if (previous && !FORM_PAGE.test(previousPath)) {
      router.back();
    } else if (nav.parent) {
      router.push(nav.parent);
    }
  }

  return (
    <header
      className="sticky top-0 z-10"
      style={{ background: "#151a10", borderBottom: "1px solid rgba(255,255,255,0.07)" }}
    >
      <div className="max-w-2xl mx-auto px-4 h-14 flex items-center gap-2">
        {isDeep ? (
          <>
            <button
              type="button"
              onClick={goBack}
              className="flex items-center gap-0.5 py-2 pr-2 -ml-1 flex-shrink-0 hover:opacity-80"
              style={{ color: "var(--text-muted)" }}
              aria-label="Tilbage"
            >
              <ChevronLeft size={20} strokeWidth={2.5} />
              <span className="text-sm font-medium">Tilbage</span>
            </button>
            <span className="font-semibold truncate" style={{ color: "var(--text)" }}>
              {nav.title}
            </span>
          </>
        ) : (
          <Link href="/dashboard" className="flex flex-col leading-none gap-0.5 hover:opacity-80 transition-opacity">
            <span className="text-base font-semibold tracking-tight" style={{ color: "var(--text)" }}>Tend</span>
            <span className="text-[10px] font-medium tracking-widest uppercase" style={{ color: "var(--text-subtle)" }}>
              {nav.title}
            </span>
          </Link>
        )}

        <Link
          href="/settings"
          className="ml-auto p-1.5 rounded-lg transition-opacity hover:opacity-70 flex-shrink-0"
          style={{ color: pathname === "/settings" ? "var(--text)" : "var(--text-subtle)" }}
          aria-label="Indstillinger"
        >
          <Settings size={20} strokeWidth={1.6} />
        </Link>
      </div>
    </header>
  );
}

export default function TopBar() {
  return (
    <Suspense fallback={<header className="sticky top-0 z-10 h-14" style={{ background: "#151a10", borderBottom: "1px solid rgba(255,255,255,0.07)" }} />}>
      <Bar />
    </Suspense>
  );
}
