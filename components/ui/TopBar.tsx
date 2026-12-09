"use client";

import { Suspense, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, Settings } from "lucide-react";
import { resolveNav } from "@/lib/navigation";

/** Sider hvor man ikke vil tilbage til (formularer): tilbage går da til oversiden i stedet */
const FORM_PAGE = /\/(new|edit)$/;

/** Samme visning, bare et andet udsnit: samme side, eller to dage i kalenderen */
function sameView(a: string, b: string) {
  if (a === b) return true;
  const day = /^\/operations\/calendar\/\d{4}-\d{2}-\d{2}$/;
  return day.test(a) && day.test(b);
}

function Bar() {
  const pathname = usePathname();
  const search = useSearchParams();
  const router = useRouter();
  const nav = resolveNav(pathname, search);
  const isDeep = nav.parent !== null;

  // Huskeliste over de sider man har besøgt i denne omgang, så "Tilbage" kan gå
  // præcis ét skridt tilbage. Skift mellem søskende-visninger på samme side
  // (fanerne på budgetsiden, måneder i kalenderen) tæller som ét skridt: de
  // slås sammen til én post, og Tilbage hopper hele posten over.
  type Entry = { key: string; path: string; parent: string | null; n: number };
  const key = pathname + (search.toString() ? `?${search.toString()}` : "");
  const stack = useRef<Entry[]>([]);
  const ownBack = useRef(false);
  const userBack = useRef(false);

  useEffect(() => {
    const onPop = () => { if (!ownBack.current) userBack.current = true; };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    const s = stack.current;
    const top = s[s.length - 1];
    if (top && top.key === key) return;

    if (ownBack.current) {                       // vi gik tilbage med knappen
      ownBack.current = false;
      s.pop();
      const now = s[s.length - 1];
      if (now) now.key = key; else s.push({ key, path: pathname, parent: nav.parent, n: 1 });
      return;
    }
    if (userBack.current) {                      // tilbage med telefonens/browserens knap
      userBack.current = false;
      if (top && top.n > 1) { top.n -= 1; top.key = key; return; }
      s.pop();
      const now = s[s.length - 1];
      if (now) now.key = key; else s.push({ key, path: pathname, parent: nav.parent, n: 1 });
      return;
    }
    if (top && sameView(top.path, pathname) && top.parent === nav.parent) {
      top.key = key; top.n += 1;                 // søskende-visning: samme skridt
    } else {
      s.push({ key, path: pathname, parent: nav.parent, n: 1 });
    }
  }, [key, pathname, nav.parent]);

  function goBack() {
    const s = stack.current;
    const top = s[s.length - 1];
    const previous = s.length >= 2 ? s[s.length - 2] : null;
    if (top && previous && !FORM_PAGE.test(previous.path)) {
      ownBack.current = true;
      window.history.go(-top.n);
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
