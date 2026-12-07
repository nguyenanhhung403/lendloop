"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { UserButton } from "@clerk/nextjs";
import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { Id } from "@convex/_generated/dataModel";
import { isConfigured } from "@/components/Providers";
import { ShieldCheck, Wrench } from "lucide-react";

type Tab = "browse" | "listings" | "requests" | "incoming" | "admin";

const CATEGORIES = [
  { value: "power_tools", label: "Power Tools" },
  { value: "garden", label: "Garden" },
  { value: "kitchen", label: "Kitchen" },
  { value: "camping", label: "Camping" },
  { value: "other", label: "Other" },
];

const CATEGORY_MAP = Object.fromEntries(CATEGORIES.map((c) => [c.value, c.label]));

function StatusBadge({ status }: { status: string }) {
  const cls =
    status === "approved" || status === "returned"
      ? "badge badge-ok"
      : status === "declined"
      ? "badge badge-bad"
      : "badge badge-warn";
  return <span className={cls}>{status}</span>;
}

function AuthenticatedDashboard() {
  const ensureUser = useMutation(api.users.ensureCurrentUser);
  const me = useQuery(api.users.getCurrentUser);

  const [tab, setTab] = useState<Tab>("browse");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [formName, setFormName] = useState("");
  const [formCategory, setFormCategory] = useState("power_tools");
  const [formCondition, setFormCondition] = useState("Good");
  const [formDesc, setFormDesc] = useState("");
  const [editingId, setEditingId] = useState<Id<"tools"> | null>(null);

  const [borrowToolId, setBorrowToolId] = useState<Id<"tools"> | null>(null);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  useEffect(() => {
    ensureUser().catch((err) => setErrorMsg(String(err)));
  }, [ensureUser]);

  const tools = useQuery(api.tools.listTools, me ? { category: categoryFilter } : "skip");
  const myListings = useQuery(api.tools.listMyListings, me ? {} : "skip");
  const myRequests = useQuery(api.loans.listMyRequests, me ? {} : "skip");
  const incomingRequests = useQuery(api.loans.listIncomingRequests, me ? {} : "skip");

  const isAdmin = me?.role === "admin";
  const adminLoans = useQuery(api.loans.listAllLoansAdmin, isAdmin ? {} : "skip");
  const adminUsers = useQuery(api.users.listUsersAdmin, isAdmin ? {} : "skip");

  const createTool = useMutation(api.tools.createTool);
  const updateTool = useMutation(api.tools.updateTool);
  const deleteTool = useMutation(api.tools.deleteTool);
  const requestBorrow = useMutation(api.loans.requestBorrow);
  const approveLoan = useMutation(api.loans.approveLoan);
  const declineLoan = useMutation(api.loans.declineLoan);
  const markReturned = useMutation(api.loans.markReturned);
  const setTrustedLender = useMutation(api.users.setTrustedLender);

  async function runAction(fn: () => Promise<unknown>) {
    setErrorMsg(null);
    try {
      await fn();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleSaveTool(e: React.FormEvent) {
    e.preventDefault();
    await runAction(async () => {
      if (editingId) {
        await updateTool({
          toolId: editingId,
          name: formName,
          category: formCategory,
          condition: formCondition,
          description: formDesc,
        });
      } else {
        await createTool({
          name: formName,
          category: formCategory,
          condition: formCondition,
          description: formDesc,
        });
      }
      setEditingId(null);
      setFormName("");
      setFormCondition("Good");
      setFormDesc("");
    });
  }

  async function handleRequestBorrow(e: React.FormEvent) {
    e.preventDefault();
    if (!borrowToolId) return;
    await runAction(async () => {
      await requestBorrow({
        toolId: borrowToolId,
        startDate,
        endDate,
      });
      setBorrowToolId(null);
      setStartDate("");
      setEndDate("");
      setTab("requests");
    });
  }

  return (
    <>
      <header className="topbar">
        <div className="brand">
          <Wrench size={20} color="#0f766e" />
          <Link href="/" className="brand-name">
            LendLoop
          </Link>
          {me && (
            <span className="badge">
              {me.name} ({me.role})
            </span>
          )}
        </div>
        <div className="row">
          <Link className="btn" href="/">
            Public View
          </Link>
          <UserButton />
        </div>
      </header>

      <main className="container">
        {errorMsg && <div className="alert alert-bad">{errorMsg}</div>}

        <div className="tabs">
          <button
            className={`tab ${tab === "browse" ? "active" : ""}`}
            onClick={() => setTab("browse")}
            type="button"
          >
            All Tools
          </button>
          <button
            className={`tab ${tab === "listings" ? "active" : ""}`}
            onClick={() => setTab("listings")}
            type="button"
          >
            My Listings ({myListings?.length ?? 0})
          </button>
          <button
            className={`tab ${tab === "requests" ? "active" : ""}`}
            onClick={() => setTab("requests")}
            type="button"
          >
            My Requests ({myRequests?.length ?? 0})
          </button>
          <button
            className={`tab ${tab === "incoming" ? "active" : ""}`}
            onClick={() => setTab("incoming")}
            type="button"
          >
            Incoming Requests ({incomingRequests?.length ?? 0})
          </button>
          {isAdmin && (
            <button
              className={`tab ${tab === "admin" ? "active" : ""}`}
              onClick={() => setTab("admin")}
              type="button"
            >
              Admin
            </button>
          )}
        </div>

        {tab === "browse" && (
          <section>
            <div className="row" style={{ marginBottom: 14, justifyContent: "space-between" }}>
              <h2 style={{ margin: 0, fontSize: "1.2rem" }}>Neighborhood Tools</h2>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filter by category"
                style={{ padding: "7px 10px", borderRadius: 7, border: "1px solid var(--border)" }}
              >
                <option value="all">All Categories</option>
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            {borrowToolId && (
              <form className="card" style={{ marginBottom: 16 }} onSubmit={handleRequestBorrow}>
                <h3 style={{ margin: "0 0 10px", fontSize: "1rem" }}>Request Date Range</h3>
                <div className="row">
                  <div className="field">
                    <label>Start Date</label>
                    <input
                      type="date"
                      required
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>End Date</label>
                    <input
                      type="date"
                      required
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                    />
                  </div>
                </div>
                <div className="row">
                  <button className="btn btn-primary" type="submit">
                    Send Borrow Request
                  </button>
                  <button className="btn" type="button" onClick={() => setBorrowToolId(null)}>
                    Cancel
                  </button>
                </div>
              </form>
            )}

            <div className="grid">
              {(tools ?? []).map((t) => (
                <article className="card" key={t._id}>
                  <div className="row" style={{ justifyContent: "space-between" }}>
                    <strong>{t.name}</strong>
                    <span className={t.isAvailable ? "badge badge-ok" : "badge badge-warn"}>
                      {t.isAvailable ? "Available" : "Loaned out"}
                    </span>
                  </div>
                  <div className="row" style={{ marginTop: 6 }}>
                    <span className="badge">{CATEGORY_MAP[t.category] ?? t.category}</span>
                    <span className="muted">Condition: {t.condition}</span>
                    {t.ownerTrustedLender && (
                      <span className="badge badge-trust">
                        <ShieldCheck size={12} style={{ verticalAlign: "middle" }} /> Trusted Lender
                      </span>
                    )}
                  </div>
                  <p style={{ margin: "8px 0" }}>{t.description}</p>
                  <p className="muted" style={{ margin: "0 0 10px" }}>
                    Owner: {t.ownerName}
                  </p>
                  <div className="row">
                    {!t.isMine && t.isAvailable && (
                      <button
                        className="btn btn-primary"
                        type="button"
                        onClick={() => setBorrowToolId(t._id)}
                      >
                        Request to Borrow
                      </button>
                    )}
                    {isAdmin && (
                      <button
                        className="btn btn-danger"
                        type="button"
                        onClick={() => runAction(() => deleteTool({ toolId: t._id }))}
                      >
                        Admin Remove
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {tab === "listings" && (
          <section>
            <form className="card" style={{ marginBottom: 18 }} onSubmit={handleSaveTool}>
              <h2 style={{ margin: "0 0 10px", fontSize: "1.1rem" }}>
                {editingId ? "Edit Tool Listing" : "List a Tool"}
              </h2>
              <div className="row">
                <div className="field" style={{ flex: 1, minWidth: 200 }}>
                  <label>Tool Name</label>
                  <input
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="e.g. Cordless Impact Driver"
                  />
                </div>
                <div className="field" style={{ minWidth: 160 }}>
                  <label>Category</label>
                  <select value={formCategory} onChange={(e) => setFormCategory(e.target.value)}>
                    {CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field" style={{ minWidth: 160 }}>
                  <label>Condition</label>
                  <input
                    required
                    value={formCondition}
                    onChange={(e) => setFormCondition(e.target.value)}
                    placeholder="Like new / Good"
                  />
                </div>
              </div>
              <div className="field">
                <label>Short Description</label>
                <textarea
                  rows={2}
                  required
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                  placeholder="Includes charger and 2 batteries."
                />
              </div>
              <div className="row">
                <button className="btn btn-primary" type="submit">
                  {editingId ? "Save Changes" : "Publish Listing"}
                </button>
                {editingId && (
                  <button
                    className="btn"
                    type="button"
                    onClick={() => {
                      setEditingId(null);
                      setFormName("");
                      setFormDesc("");
                    }}
                  >
                    Cancel Edit
                  </button>
                )}
              </div>
            </form>

            <div className="grid">
              {(myListings ?? []).map((item) => (
                <article className="card" key={item._id}>
                  <div className="row" style={{ justifyContent: "space-between" }}>
                    <strong>{item.name}</strong>
                    <span className={item.isAvailable ? "badge badge-ok" : "badge badge-warn"}>
                      {item.isAvailable ? "Available" : "Loaned out"}
                    </span>
                  </div>
                  <p className="muted" style={{ margin: "6px 0" }}>
                    {CATEGORY_MAP[item.category] ?? item.category} &bull; {item.condition}
                  </p>
                  <p style={{ margin: "6px 0 12px" }}>{item.description}</p>
                  <div className="row">
                    <button
                      className="btn"
                      type="button"
                      onClick={() => {
                        setEditingId(item._id);
                        setFormName(item.name);
                        setFormCategory(item.category);
                        setFormCondition(item.condition);
                        setFormDesc(item.description);
                      }}
                    >
                      Edit
                    </button>
                    <button
                      className="btn btn-danger"
                      type="button"
                      onClick={() => runAction(() => deleteTool({ toolId: item._id }))}
                    >
                      Delete
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {tab === "requests" && (
          <section className="grid">
            {(myRequests ?? []).map((loan) => (
              <article className="card" key={loan._id}>
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <strong>{loan.toolName}</strong>
                  <StatusBadge status={loan.status} />
                </div>
                <p className="muted" style={{ margin: "6px 0" }}>
                  Lender: {loan.lenderName}
                </p>
                <p style={{ margin: "4px 0" }}>
                  Dates: {loan.startDate} &rarr; {loan.endDate}
                </p>
                {loan.lastAutomationActivity && (
                  <p className="badge" style={{ marginTop: 6 }}>
                    {loan.lastAutomationActivity}
                  </p>
                )}
              </article>
            ))}
          </section>
        )}

        {tab === "incoming" && (
          <section className="grid">
            {(incomingRequests ?? []).map((loan) => (
              <article className="card" key={loan._id}>
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <strong>{loan.toolName}</strong>
                  <StatusBadge status={loan.status} />
                </div>
                <p className="muted" style={{ margin: "6px 0" }}>
                  Borrower: {loan.borrowerName}
                </p>
                <p style={{ margin: "4px 0 10px" }}>
                  Dates: {loan.startDate} &rarr; {loan.endDate}
                </p>
                {loan.lastAutomationActivity && (
                  <p className="badge" style={{ marginBottom: 10 }}>
                    {loan.lastAutomationActivity}
                  </p>
                )}
                <div className="row">
                  {loan.status === "pending" && (
                    <>
                      <button
                        className="btn btn-primary"
                        type="button"
                        onClick={() => runAction(() => approveLoan({ loanId: loan._id }))}
                      >
                        Approve
                      </button>
                      <button
                        className="btn btn-danger"
                        type="button"
                        onClick={() => runAction(() => declineLoan({ loanId: loan._id }))}
                      >
                        Decline
                      </button>
                    </>
                  )}
                  {loan.status === "approved" && (
                    <button
                      className="btn btn-primary"
                      type="button"
                      onClick={() => runAction(() => markReturned({ loanId: loan._id }))}
                    >
                      Mark Returned
                    </button>
                  )}
                </div>
              </article>
            ))}
          </section>
        )}

        {tab === "admin" && isAdmin && (
          <section style={{ display: "grid", gap: 18 }}>
            <div className="card">
              <h2 style={{ margin: "0 0 10px", fontSize: "1.1rem" }}>Neighbors &amp; Trusted Lenders</h2>
              {(adminUsers ?? []).map((u) => (
                <div
                  key={u._id}
                  className="row"
                  style={{
                    justifyContent: "space-between",
                    padding: "8px 0",
                    borderBottom: "1px solid var(--border)",
                  }}
                >
                  <div>
                    <strong>{u.name}</strong> <span className="muted">({u.email || u.role})</span>
                  </div>
                  <button
                    className={`btn ${u.trustedLender ? "btn-primary" : ""}`}
                    type="button"
                    onClick={() =>
                      runAction(() => setTrustedLender({ userId: u._id, trusted: !u.trustedLender }))
                    }
                  >
                    {u.trustedLender ? "Trusted Lender" : "Mark Trusted Lender"}
                  </button>
                </div>
              ))}
            </div>

            <div className="card">
              <h2 style={{ margin: "0 0 10px", fontSize: "1.1rem" }}>All Loans (Admin Audit)</h2>
              {(adminLoans ?? []).map((loan) => (
                <div
                  key={loan._id}
                  className="row"
                  style={{
                    justifyContent: "space-between",
                    padding: "8px 0",
                    borderBottom: "1px solid var(--border)",
                  }}
                >
                  <span>
                    <strong>{loan.toolName}</strong> &bull; {loan.borrowerName} &larr;{" "}
                    {loan.lenderName} ({loan.startDate} to {loan.endDate})
                  </span>
                  <div className="row">
                    {loan.lastAutomationActivity && (
                      <span className="badge">{loan.lastAutomationActivity}</span>
                    )}
                    <StatusBadge status={loan.status} />
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </>
  );
}

export default function DashboardClient() {
  if (!isConfigured) {
    return (
      <main className="container">
        <div className="alert alert-warn">
          Configure <code>.env.local</code> with your Clerk and Convex keys first, then run{" "}
          <code>npx convex dev</code>.
        </div>
        <Link className="btn" href="/">
          Back Home
        </Link>
      </main>
    );
  }
  return <AuthenticatedDashboard />;
}
