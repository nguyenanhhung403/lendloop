"use client";

import React, { useMemo } from "react";
import { ClerkProvider, useAuth } from "@clerk/nextjs";
import { ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";

const clerkKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? "";
const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL ?? "";

export const isConfigured =
  Boolean(clerkKey && convexUrl) &&
  !clerkKey.includes("replace_me") &&
  !convexUrl.includes("your-deployment");

export function Providers({ children }: { children: React.ReactNode }) {
  const convex = useMemo(
    () => (isConfigured ? new ConvexReactClient(convexUrl) : null),
    []
  );

  if (!isConfigured || !convex) {
    return <>{children}</>;
  }

  return (
    <ClerkProvider publishableKey={clerkKey}>
      <ConvexProviderWithClerk client={convex} useAuth={useAuth}>
        {children}
      </ConvexProviderWithClerk>
    </ClerkProvider>
  );
}
