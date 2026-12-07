"use client";

import Link from "next/link";
import { Show, SignInButton, UserButton } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { isConfigured } from "@/components/Providers";
import { Wrench } from "lucide-react";

const CATEGORY_LABELS: Record<string, string> = {
  power_tools: "Power Tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  other: "Other",
};

function PublicToolBoard() {
  const tools = useQuery(api.tools.listPublicTools);

  if (tools === undefined) {
    return <p className="muted">Loading available neighborhood tools...</p>;
  }

  if (tools.length === 0) {
    return (
      <div className="card">
        <p style={{ margin: 0 }}>
          No tools are currently available. Sign in to list the first tool in your neighborhood.
        </p>
      </div>
    );
  }

  return (
    <div className="grid">
      {tools.map((tool) => (
        <article className="card" key={tool.id}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <strong style={{ fontSize: "1.02rem" }}>{tool.name}</strong>
            <span className="badge">{CATEGORY_LABELS[tool.category] ?? tool.category}</span>
          </div>
          <p className="muted" style={{ margin: "8px 0 0" }}>
            Available to borrow &bull; Sign in to view details
          </p>
        </article>
      ))}
    </div>
  );
}

export default function HomePage() {
  return (
    <>
      <header className="topbar">
        <div className="brand">
          <Wrench size={20} color="#0f766e" />
          <span className="brand-name">LendLoop</span>
          <span className="brand-tag">Borrow what you need. Lend what you don&apos;t.</span>
        </div>
        <div className="row">
          {isConfigured ? (
            <>
              <Show when="signed-out">
                <SignInButton mode="modal" forceRedirectUrl="/dashboard">
                  <button className="btn btn-primary" type="button">
                    Sign in to lend or borrow
                  </button>
                </SignInButton>
              </Show>
              <Show when="signed-in">
                <Link className="btn btn-primary" href="/dashboard">
                  Open Dashboard
                </Link>
                <UserButton />
              </Show>
            </>
          ) : (
            <Link className="btn btn-primary" href="/dashboard">
              Setup Required (.env.local)
            </Link>
          )}
        </div>
      </header>

      <main className="container">
        <section style={{ marginBottom: 24 }}>
          <h1 style={{ margin: "0 0 6px", fontSize: "1.8rem" }}>
            Borrow what you need. Lend what you don&apos;t.
          </h1>
          <p className="muted" style={{ margin: 0 }}>
            Public preview shows only tool names and categories—owner profiles and loan history
            stay private until you sign in.
          </p>
        </section>

        {isConfigured ? (
          <PublicToolBoard />
        ) : (
          <div className="alert alert-warn">
            <strong>Local setup pending:</strong> Copy <code>.env.example</code> to{" "}
            <code>.env.local</code>, add your Clerk and Convex keys, and run{" "}
            <code>npx convex dev</code> to connect the live database.
          </div>
        )}
      </main>
    </>
  );
}
