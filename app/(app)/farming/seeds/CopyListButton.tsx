"use client";

import { useState } from "react";
import { Copy, Check } from "lucide-react";

export default function CopyListButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Udklipsholder utilgængelig — brugeren kan stadig markere listen manuelt
    }
  }

  return (
    <button type="button" onClick={handleCopy} className="flex items-center gap-1.5 text-xs text-earth-300 hover:text-earth-100 transition-colors">
      {copied ? <Check size={13} /> : <Copy size={13} />}
      {copied ? "Kopieret" : "Kopiér liste"}
    </button>
  );
}
