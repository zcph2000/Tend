import { createClient } from "@/lib/supabase/server";
import FarmSettingsForm from "./FarmSettingsForm";
import LogoutButton from "./LogoutButton";
import Link from "next/link";
import { Leaf, ChevronRight } from "lucide-react";

export default async function SettingsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  const { data: farm } = await supabase
    .from("farms")
    .select("*")
    .eq("user_id", user!.id)
    .single();

  return (
    <div className="space-y-4">
      <div className="card">
        <h2 className="font-semibold text-earth-50 mb-1">Din konto</h2>
        <p className="text-earth-300 text-sm">{user?.email}</p>
      </div>

      <FarmSettingsForm farm={farm} userId={user!.id} />

      <Link href="/about" className="card flex items-center gap-3 hover:brightness-110 transition-all">
        <Leaf size={18} className="text-earth-300 flex-shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-earth-100">Om Tend</p>
          <p className="text-xs text-earth-300 mt-0.5">Regenerative principper og hvad vi stræber efter</p>
        </div>
        <ChevronRight size={16} className="text-earth-500 flex-shrink-0" />
      </Link>

      <LogoutButton />
    </div>
  );
}
