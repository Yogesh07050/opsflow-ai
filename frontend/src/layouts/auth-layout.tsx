import { BadgeCheck, ShieldCheck, Sparkles } from "lucide-react";
import { Outlet } from "react-router";

import { Brand } from "@/components/common/brand";

const HIGHLIGHTS = [
  {
    icon: Sparkles,
    title: "AI understands and proposes",
    text: "Documents are read, classified and summarised — never trusted blindly.",
  },
  {
    icon: ShieldCheck,
    title: "Rules validate, humans approve",
    text: "Deterministic policies and accountable approvers decide every financial step.",
  },
  {
    icon: BadgeCheck,
    title: "Everything is traceable",
    text: "A complete execution timeline and audit trail for every request.",
  },
];

export function AuthLayout() {
  return (
    <div className="grid min-h-screen bg-background lg:grid-cols-[1.1fr_1fr]">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-slate-950 p-10 text-slate-100 lg:flex">
        <div
          className="pointer-events-none absolute inset-0 opacity-70"
          style={{
            background:
              "radial-gradient(60rem 30rem at 10% 0%, rgba(99,102,241,.45), transparent 60%), radial-gradient(40rem 24rem at 90% 100%, rgba(139,92,246,.35), transparent 60%)",
          }}
          aria-hidden="true"
        />
        <div className="relative">
          <Brand className="[&_div]:text-slate-100 [&_div_div:last-child]:text-slate-400" />
        </div>
        <div className="relative max-w-md space-y-8">
          <div>
            <h2 className="text-3xl font-semibold leading-tight tracking-tight">
              Business operations, automated with judgment.
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-300">
              Purchase requests, expenses and vendor onboarding — processed by AI, validated by your
              policies, approved by your people.
            </p>
          </div>
          <ul className="space-y-5">
            {HIGHLIGHTS.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-3">
                <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-white/10">
                  <Icon className="size-4 text-indigo-200" aria-hidden="true" />
                </div>
                <div>
                  <div className="text-sm font-medium">{title}</div>
                  <div className="text-sm text-slate-400">{text}</div>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-slate-500">© {new Date().getFullYear()} OpsFlow AI</p>
      </aside>

      <main className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-md">
          <div className="mb-8 lg:hidden">
            <Brand />
          </div>
          <Outlet />
        </div>
      </main>
    </div>
  );
}
