/** @format */

"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import { localDevSignInAction } from "@/app/(auth)/login/actions";
import { Button } from "@/components/ui/button";
import {
  Loader2,
  ShieldCheck,
  ChevronRight,
  User,
} from "lucide-react";

// Google Icon Component
const GoogleIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" xmlns="http://www.w3.org/2000/svg">
    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" fill="#FBBC05"/>
    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.66l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
  </svg>
);

function LoginContent() {
  const [isLoading, setIsLoading] = useState(false);
  const [localDevMode, setLocalDevMode] = useState(false);
  const searchParams = useSearchParams();
  const nextParam = searchParams.get("next");

  useEffect(() => {
    fetch("/api/auth/session", { cache: "no-store" })
      .then((res) => res.json())
      .then((json) => {
        if (json?.localDevMode) setLocalDevMode(true);
      })
      .catch(() => {});
  }, []);

  const handleGoogleLogin = async () => {
    setIsLoading(true);
    const supabase = createClient();
    try {
      const callbackUrl = new URL(`${window.location.origin}/auth/callback`);
      if (nextParam && nextParam.startsWith("/") && !nextParam.startsWith("//")) {
        callbackUrl.searchParams.set("next", nextParam);
      }

      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: callbackUrl.toString(),
        },
      });
      if (error) throw error;
    } catch (error) {
      console.error("Login error:", error);
      setIsLoading(false);
    }
  };

  const handleLocalSignIn = async (role: "admin" | "guest") => {
    setIsLoading(true);
    await localDevSignInAction(role, nextParam ?? undefined);
  };

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-surface text-on-surface pt-28 pb-16 px-4">
      <div className="w-full max-w-md space-y-6">
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-8 md:p-10 space-y-8">
          {/* Brand Header */}
          <div className="text-center space-y-2 pb-6 border-b border-outline-variant">
            <span className="font-label text-label-md text-secondary uppercase block">
              142 East Pender St · Vancouver
            </span>
            <h1 className="font-headline text-display-md-mobile text-primary">
              Pender &amp; Silk
            </h1>
            <p className="font-body text-body-sm text-on-surface-variant pt-1">
              {localDevMode
                ? "Local Test Mode active — sign in immediately as administrator or guest."
                : "Sign in to view your reservations or manage property operations."}
            </p>
          </div>

          {/* Auth Actions */}
          <div className="space-y-3">
            {localDevMode ? (
              <>
                <Button
                  type="button"
                  onClick={() => handleLocalSignIn("admin")}
                  disabled={isLoading}
                  className="w-full h-12 rounded-full bg-primary hover:bg-primary-container text-on-primary flex items-center justify-center gap-2.5 font-body text-label-lg"
                >
                  {isLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <>
                      <ShieldCheck className="h-4 w-4 text-on-primary" />
                      <span>Sign in as Local Admin</span>
                      <ChevronRight className="h-4 w-4 text-on-primary" />
                    </>
                  )}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleLocalSignIn("guest")}
                  disabled={isLoading}
                  className="w-full h-12 rounded-full bg-surface-container-lowest hover:bg-surface-container-low text-on-surface border-outline-variant flex items-center justify-center gap-2.5 font-body text-label-lg"
                >
                  <User className="h-4 w-4 text-secondary" />
                  <span>Sign in as Local Guest</span>
                  <ChevronRight className="h-4 w-4 text-outline" />
                </Button>
              </>
            ) : (
              <Button
                type="button"
                onClick={handleGoogleLogin}
                disabled={isLoading}
                className="w-full h-12 rounded-full bg-primary hover:bg-primary-container text-on-primary flex items-center justify-center gap-3 font-body text-label-lg transition-colors"
              >
                {isLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <>
                    <GoogleIcon />
                    <span>Continue with Google</span>
                    <ChevronRight className="h-4 w-4 text-on-primary" />
                  </>
                )}
              </Button>
            )}
          </div>

          {/* Security Footer */}
          <div className="pt-5 border-t border-outline-variant flex items-center justify-center gap-2.5 text-on-surface-variant">
            <ShieldCheck className="h-4 w-4 text-secondary shrink-0" />
            <span className="font-label text-label-sm uppercase">
              Encrypted Session · Direct Guest Portal
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen w-full flex items-center justify-center bg-surface">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}