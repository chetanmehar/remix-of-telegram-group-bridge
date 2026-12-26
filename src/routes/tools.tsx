import { createFileRoute, Link } from "@tanstack/react-router";
import { Settings, SlidersHorizontal, Bell, Users, UsersRound, Clock, Headphones, ChevronRight } from "lucide-react";
import { AppMenu } from "@/components/AppMenu";

export const Route = createFileRoute("/tools")({
  head: () => ({
    meta: [
      { title: "Settings & Tools — Yonic Forward Pro" },
      { name: "description", content: "App settings, security, backup, API, notifications and tools." },
      { property: "og:title", content: "Settings & Tools — Yonic Forward Pro" },
      { property: "og:description", content: "App settings, security, backup, API, notifications and tools." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ToolsPage,
});

const LINKS = [
  { to: "/settings", t: "Forward Settings", d: "Delay, copy mode, media and saved preferences", I: SlidersHorizontal },
  { to: "/accounts", t: "Telegram Accounts", d: "Connect, refresh and enable accounts", I: UsersRound },
  { to: "/groups", t: "Groups", d: "Scan, import and manage groups", I: Users },
  { to: "/schedule", t: "Schedule", d: "Run forwarding tasks at a set time", I: Clock },
  { to: "/notifications", t: "Notifications", d: "Messages and notification preferences", I: Bell },
  { to: "/support", t: "Help & Support", d: "Tickets and frequently asked questions", I: Headphones },
] as const;

function ToolsPage() {
  return (
    <main className="min-h-screen bg-app px-3 py-4 text-foreground">
      <div className="mx-auto max-w-md space-y-4">
        <header className="flex items-center gap-3">
          <AppMenu />
          <Settings className="size-9 shrink-0" />
          <div className="min-w-0 flex-1"><h1 className="truncate text-lg font-black italic">Settings & Tools</h1><p className="truncate text-xs text-muted-foreground">Everything you can change, in one place</p></div>
        </header>
        <nav className="glass divide-y divide-border overflow-hidden rounded-2xl" aria-label="Settings">
          {LINKS.map(({ to, t, d, I }) => (
            <Link key={to} to={to} className="flex min-h-14 items-center gap-3 p-3">
              <I className="size-6 shrink-0 text-primary" />
              <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{t}</span><span className="block text-xs text-muted-foreground">{d}</span></span>
              <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
            </Link>
          ))}
        </nav>
        <p className="text-xs text-muted-foreground">App security, backups and integrations are managed by the Owner.</p>
      </div>
    </main>
  );
}
