import { redirect } from "next/navigation";
import { getSessionUser } from "@/server/auth";
import { Sidebar } from "@/components/Sidebar";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  return (
    <div className="flex min-h-screen">
      <Sidebar
        user={{
          name: user.name,
          email: user.email,
          role: user.role,
          plan: user.subscription?.tier ?? "FREE_TRIAL",
        }}
      />
      <div className="flex-1 lg:pl-64">
        <main className="mx-auto w-full max-w-7xl px-4 pb-28 pt-6 sm:px-6 sm:pb-10 sm:pt-8 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
