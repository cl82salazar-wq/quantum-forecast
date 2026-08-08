import { createFileRoute, Link } from "@tanstack/react-router";
import { GROK_PROVIDERS, authEnabled, signIn } from "@/lib/auth/client";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Atom } from "lucide-react";

export const Route = createFileRoute("/login")({ component: Login });

function Login() {
  return (
    <main className="grid min-h-dvh place-items-center bg-bg px-4 pt-[var(--grok-banner-h,0px)]">
      <Card className="w-full max-w-sm border-border bg-card">
        <CardHeader className="text-center">
          <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-surface-elevated">
            <Atom className="h-5 w-5 text-quantum" />
          </div>
          <CardTitle>Sign in to Quantum Forecast</CardTitle>
          <CardDescription>
            Optional — forecasts work as a guest. Sign in to save sessions later.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {authEnabled ? (
            GROK_PROVIDERS.map((p) => (
              <Button
                key={p.providerId}
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => signIn(p.providerId, { callbackURL: "/" })}
              >
                Continue with {p.label}
              </Button>
            ))
          ) : (
            <p className="text-center text-sm text-muted-foreground">
              Sign-in is disabled.
            </p>
          )}
          <Button asChild variant="ghost" className="w-full">
            <Link to="/">Back to app</Link>
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
