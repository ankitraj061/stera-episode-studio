import { ReactNode } from "react";
import { Sparkles, ShieldCheck, Cpu } from "lucide-react";

const FEATURES = [
  { icon: ShieldCheck, text: "Faces are blurred before anything ever reaches the browser" },
  { icon: Cpu, text: "Long-running jobs processed off the request path, status polled live" },
  { icon: Sparkles, text: "Quality reports and health scores generated for every episode" },
];

export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-[80vh] grid-cols-1 items-center gap-12 lg:grid-cols-2">
      <div className="hidden lg:block">
        <h1 className="text-4xl font-semibold leading-tight tracking-tight text-white">
          Turn raw egocentric
          <br />
          recordings into
          <br />
          <span className="bg-gradient-to-r from-accent to-accent-glow bg-clip-text text-transparent">
            reviewable episodes.
          </span>
        </h1>
        <p className="mt-4 max-w-md text-sm leading-relaxed text-gray-400">
          Find a recording, run it through the pipeline, watch it process in real time, and
          review the result — without ever touching a terminal.
        </p>
        <ul className="mt-10 space-y-4">
          {FEATURES.map(({ icon: Icon, text }) => (
            <li key={text} className="flex items-start gap-3 text-sm text-gray-300">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-surface-raised border border-border">
                <Icon className="h-3.5 w-3.5 text-accent-glow" />
              </span>
              {text}
            </li>
          ))}
        </ul>
      </div>
      <div className="mx-auto w-full max-w-sm">{children}</div>
    </div>
  );
}
