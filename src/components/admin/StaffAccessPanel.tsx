"use client";

import React, { useCallback, useEffect, useState } from "react";

interface RoleOption {
  id: string;
  key: string;
  name: string;
  description: string | null;
  rank: number;
  isSystem: boolean;
}

interface StaffUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  roles: Array<{
    key: string;
    name: string;
    rank: number;
  }>;
}

export function StaffAccessPanel() {
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [currentUserRoles, setCurrentUserRoles] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    text: string;
    type: "success" | "error";
    generatedPassword?: string;
    email?: string;
  } | null>(null);

  // Add user form state
  const [email, setEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [roleKey, setRoleKey] = useState("admin");
  const [password, setPassword] = useState("");
  const [showCreatePassword, setShowCreatePassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Filter & per-row state
  const [search, setSearch] = useState("");
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [resetPasswordUserId, setResetPasswordUserId] = useState<string | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState("");
  const [resetPasswordConfirm, setResetPasswordConfirm] = useState("");
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [copiedPassword, setCopiedPassword] = useState(false);

  const isCurrentOwner = currentUserRoles.includes("owner");

  const fetchAccessData = useCallback(async () => {
    const res = await fetch("/api/admin/access", { cache: "no-store" });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || "Failed to load staff access.");
    }
    return data as {
      users?: StaffUser[];
      roles?: RoleOption[];
      currentUserId?: string | null;
      currentUserRoles?: string[];
    };
  }, []);

  const reloadAccess = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAccessData();
      setUsers(data.users ?? []);
      setRoles(data.roles ?? []);
      setCurrentUserId(data.currentUserId ?? null);
      setCurrentUserRoles(data.currentUserRoles ?? []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load staff access.");
    } finally {
      setLoading(false);
    }
  }, [fetchAccessData]);

  useEffect(() => {
    let active = true;
    fetchAccessData()
      .then((data) => {
        if (!active) return;
        setUsers(data.users ?? []);
        setRoles(data.roles ?? []);
        setCurrentUserId(data.currentUserId ?? null);
        setCurrentUserRoles(data.currentUserRoles ?? []);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load staff access.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchAccessData]);

  async function handleGrantAccess(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setBanner(null);

    try {
      const res = await fetch("/api/admin/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          firstName,
          lastName,
          roleKey,
          password: password.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to grant access.");
      }

      setBanner({
        text: `Granted ${roleKey} access to ${data.user.email}. They can sign in at /admin/login via Email OTP or password.`,
        type: "success",
        generatedPassword: data.generatedPassword,
        email: data.user.email,
      });
      setEmail("");
      setFirstName("");
      setLastName("");
      setPassword("");
      await reloadAccess();
    } catch (err: unknown) {
      setBanner({
        text: err instanceof Error ? err.message : "Failed to grant access.",
        type: "error",
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpdateUser(
    userId: string,
    payload: { roleKey?: string; isActive?: boolean; password?: string; generatePassword?: boolean },
    successText: string,
    userEmail?: string,
  ) {
    setBusyUserId(userId);
    setBanner(null);
    setCopiedPassword(false);
    try {
      const res = await fetch(`/api/admin/access/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Update failed.");
      }
      setBanner({
        text: successText,
        type: "success",
        generatedPassword: data.generatedPassword,
        email: userEmail ?? data.user?.email,
      });
      setResetPasswordUserId(null);
      setResetPasswordValue("");
      setResetPasswordConfirm("");
      setShowResetPassword(false);
      await reloadAccess();
    } catch (err: unknown) {
      setBanner({
        text: err instanceof Error ? err.message : "Update failed.",
        type: "error",
      });
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleRevokeUser(user: StaffUser) {
    if (
      !confirm(
        `Revoke admin access for ${user.email}? They will be signed out immediately and will no longer be able to access the CMS portal.`,
      )
    ) {
      return;
    }

    setBusyUserId(user.id);
    setBanner(null);
    try {
      const res = await fetch(`/api/admin/access/${user.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to revoke access.");
      }
      setBanner({
        text: `Revoked access for ${user.email}.`,
        type: "success",
      });
      await reloadAccess();
    } catch (err: unknown) {
      setBanner({
        text: err instanceof Error ? err.message : "Failed to revoke access.",
        type: "error",
      });
    } finally {
      setBusyUserId(null);
    }
  }

  const filteredUsers = users.filter((u) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      u.email.toLowerCase().includes(q) ||
      u.firstName.toLowerCase().includes(q) ||
      u.lastName.toLowerCase().includes(q) ||
      u.roles.some((r) => r.key.toLowerCase().includes(q) || r.name.toLowerCase().includes(q))
    );
  });

  const selectedRoleMeta = roles.find((r) => r.key === roleKey);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      {/* Status Banner */}
      {banner && (
        <div
          style={{
            padding: "14px 18px",
            borderRadius: 8,
            border: `1px solid ${banner.type === "success" ? "var(--md-success)" : "var(--md-danger)"}`,
            background: "var(--md-bg-raised)",
            color: banner.type === "success" ? "var(--md-emerald-deep)" : "var(--md-danger)",
            fontSize: "0.875rem",
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
            <span style={{ fontWeight: 600 }}>{banner.text}</span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              style={{
                background: "transparent",
                border: "none",
                cursor: "pointer",
                color: "inherit",
                fontWeight: 600,
              }}
            >
              ✕
            </button>
          </div>
          {banner.generatedPassword && (
            <div
              style={{
                background: "var(--md-bg)",
                border: "1px solid var(--md-rule-strong)",
                borderRadius: 6,
                padding: "10px 12px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                flexWrap: "wrap",
              }}
            >
              <div>
                <div style={{ fontSize: "0.75rem", color: "var(--md-fg-secondary)", marginBottom: 2 }}>
                  One-time generated password for <strong>{banner.email}</strong> (shown once):
                </div>
                <code style={{ fontSize: "0.9rem", fontWeight: 700, color: "var(--md-emerald-deep)" }}>
                  {banner.generatedPassword}
                </code>
              </div>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(banner.generatedPassword ?? "");
                  setCopiedPassword(true);
                }}
                style={{
                  padding: "6px 12px",
                  borderRadius: 6,
                  border: "1px solid var(--md-emerald-deep)",
                  background: "var(--md-emerald-deep)",
                  color: "var(--md-fg-inverse)",
                  fontSize: "0.75rem",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {copiedPassword ? "Copied" : "Copy Password"}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Grant Access Card */}
      <section
        style={{
          background: "var(--md-bg)",
          border: "1px solid var(--md-rule)",
          borderRadius: 10,
          padding: 24,
        }}
      >
        <div style={{ marginBottom: 16 }}>
          <h2
            style={{
              margin: 0,
              fontFamily: "var(--md-font-display)",
              fontSize: "1.15rem",
              color: "var(--md-emerald-deep)",
            }}
          >
            Grant Admin or Staff Access
          </h2>
          <p style={{ margin: "4px 0 0", fontSize: "0.825rem", color: "var(--md-fg-secondary)" }}>
            Add an email address to the CMS &amp; Admin Portal. Staff can sign in using Email OTP or password at{" "}
            <code>/admin/login</code>.
          </p>
        </div>

        <form
          onSubmit={handleGrantAccess}
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
            gap: 14,
            alignItems: "end",
          }}
        >
          <label
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 6,
              fontSize: "0.8rem",
              fontWeight: 600,
              color: "var(--md-emerald-deep)",
            }}
          >
            Email Address *
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              style={{
                padding: "9px 12px",
                borderRadius: 6,
                border: "1px solid var(--md-rule-strong)",
                background: "var(--md-bg)",
                color: "var(--md-fg)",
                fontSize: "0.875rem",
              }}
            />
          </label>

          <label
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 6,
              fontSize: "0.8rem",
              fontWeight: 600,
              color: "var(--md-emerald-deep)",
            }}
          >
            Role *
            <select
              value={roleKey}
              onChange={(e) => setRoleKey(e.target.value)}
              style={{
                padding: "9px 12px",
                borderRadius: 6,
                border: "1px solid var(--md-rule-strong)",
                fontSize: "0.875rem",
                background: "var(--md-bg)",
                color: "var(--md-fg)",
              }}
            >
              {roles
                .filter((r) => isCurrentOwner || r.key !== "owner")
                .map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.name} ({r.key})
                  </option>
                ))}
            </select>
          </label>

          <label
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 6,
              fontSize: "0.8rem",
              fontWeight: 600,
              color: "var(--md-emerald-deep)",
            }}
          >
            First Name
            <input
              type="text"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              placeholder="Optional"
              style={{
                padding: "9px 12px",
                borderRadius: 6,
                border: "1px solid var(--md-rule-strong)",
                background: "var(--md-bg)",
                color: "var(--md-fg)",
                fontSize: "0.875rem",
              }}
            />
          </label>

          <label
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 6,
              fontSize: "0.8rem",
              fontWeight: 600,
              color: "var(--md-emerald-deep)",
            }}
          >
            Last Name
            <input
              type="text"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              placeholder="Optional"
              style={{
                padding: "9px 12px",
                borderRadius: 6,
                border: "1px solid var(--md-rule-strong)",
                background: "var(--md-bg)",
                color: "var(--md-fg)",
                fontSize: "0.875rem",
              }}
            />
          </label>

          <label
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 6,
              fontSize: "0.8rem",
              fontWeight: 600,
              color: "var(--md-emerald-deep)",
            }}
          >
            Password (optional, min 12 chars)
            <div style={{ display: "flex", gap: 6 }}>
              <input
                type={showCreatePassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Leave blank to auto-generate"
                minLength={password ? 12 : undefined}
                style={{
                  flex: 1,
                  minWidth: 0,
                  padding: "9px 12px",
                  borderRadius: 6,
                  border: "1px solid var(--md-rule-strong)",
                  background: "var(--md-bg)",
                  color: "var(--md-fg)",
                  fontSize: "0.875rem",
                }}
              />
              <button
                type="button"
                onClick={() => setShowCreatePassword((v) => !v)}
                style={{
                  padding: "0 10px",
                  borderRadius: 6,
                  border: "1px solid var(--md-rule-strong)",
                  background: "var(--md-bg-raised)",
                  color: "var(--md-fg)",
                  fontSize: "0.75rem",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {showCreatePassword ? "Hide" : "Show"}
              </button>
            </div>
          </label>

          <button
            type="submit"
            disabled={submitting}
            style={{
              padding: "10px 18px",
              borderRadius: 6,
              border: "none",
              background: "var(--md-emerald-deep)",
              color: "var(--md-fg-inverse)",
              fontSize: "0.875rem",
              fontWeight: 600,
              cursor: submitting ? "wait" : "pointer",
              opacity: submitting ? 0.7 : 1,
            }}
          >
            {submitting ? "Granting..." : "Grant Access"}
          </button>
        </form>

        {selectedRoleMeta?.description && (
          <div style={{ marginTop: 12, fontSize: "0.78rem", color: "var(--md-fg-secondary)" }}>
            <strong>{selectedRoleMeta.name}:</strong> {selectedRoleMeta.description}
          </div>
        )}
      </section>

      {/* Existing Staff List */}
      <section
        style={{
          background: "var(--md-bg)",
          border: "1px solid var(--md-rule)",
          borderRadius: 10,
          padding: 24,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 16,
            flexWrap: "wrap",
            marginBottom: 16,
          }}
        >
          <div>
            <h2
              style={{
                margin: 0,
                fontFamily: "var(--md-font-display)",
                fontSize: "1.15rem",
                color: "var(--md-emerald-deep)",
              }}
            >
              Authorized Portal Accounts ({filteredUsers.length})
            </h2>
            <p style={{ margin: "4px 0 0", fontSize: "0.825rem", color: "var(--md-fg-secondary)" }}>
              Change roles, suspend or reactivate accounts, reset passwords, or revoke portal access.
            </p>
          </div>

          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by email or role..."
            style={{
              padding: "8px 12px",
              borderRadius: 6,
              border: "1px solid var(--md-rule-strong)",
              background: "var(--md-bg)",
              color: "var(--md-fg)",
              fontSize: "0.85rem",
              minWidth: 240,
            }}
          />
        </div>

        {loading ? (
          <div style={{ padding: 24, textAlign: "center", color: "var(--md-fg-secondary)", fontSize: "0.875rem" }}>
            Loading staff access directory...
          </div>
        ) : error ? (
          <div
            style={{
              padding: 16,
              borderRadius: 6,
              background: "var(--md-bg-raised)",
              border: "1px solid var(--md-danger)",
              color: "var(--md-danger)",
              fontSize: "0.875rem",
            }}
          >
            {error}
          </div>
        ) : filteredUsers.length === 0 ? (
          <div style={{ padding: 24, textAlign: "center", color: "var(--md-fg-secondary)", fontSize: "0.875rem" }}>
            No matching staff accounts found.
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
              <thead>
                <tr
                  style={{
                    borderBottom: "1px solid var(--md-rule-strong)",
                    textAlign: "left",
                    color: "var(--md-fg-secondary)",
                    fontSize: "0.75rem",
                    textTransform: "uppercase",
                  }}
                >
                  <th style={{ padding: "10px 8px" }}>Account</th>
                  <th style={{ padding: "10px 8px" }}>Role</th>
                  <th style={{ padding: "10px 8px" }}>Status</th>
                  <th style={{ padding: "10px 8px" }}>Last Login</th>
                  <th style={{ padding: "10px 8px", textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((u) => {
                  const isSelf = u.id === currentUserId;
                  const primaryRole = u.roles[0]?.key ?? "";
                  const targetIsOwner = u.roles.some((r) => r.key === "owner");
                  const canModifyTarget = !targetIsOwner || isCurrentOwner;
                  const isBusy = busyUserId === u.id;

                  return (
                    <React.Fragment key={u.id}>
                      <tr style={{ borderBottom: "1px solid var(--md-rule)" }}>
                        <td style={{ padding: "12px 8px" }}>
                          <div
                            style={{
                              fontWeight: 600,
                              color: "var(--md-emerald-deep)",
                              display: "flex",
                              alignItems: "center",
                              gap: 6,
                            }}
                          >
                            <span>{u.email}</span>
                            {isSelf && (
                              <span
                                style={{
                                  fontSize: "0.65rem",
                                  padding: "2px 6px",
                                  borderRadius: 4,
                                  background: "var(--md-bg-raised)",
                                  border: "1px solid var(--md-rule-strong)",
                                  color: "var(--md-emerald-deep)",
                                  fontWeight: 700,
                                }}
                              >
                                YOU
                              </span>
                            )}
                          </div>
                          {(u.firstName || u.lastName) && (
                            <div style={{ fontSize: "0.75rem", color: "var(--md-fg-secondary)" }}>
                              {[u.firstName, u.lastName].filter(Boolean).join(" ")}
                            </div>
                          )}
                        </td>

                        <td style={{ padding: "12px 8px" }}>
                          <select
                            aria-label={`Role for ${u.email}`}
                            value={primaryRole}
                            disabled={isBusy || !canModifyTarget}
                            onChange={(e) =>
                              void handleUpdateUser(
                                u.id,
                                { roleKey: e.target.value },
                                `Updated role for ${u.email} to ${e.target.value}.`,
                              )
                            }
                            style={{
                              padding: "6px 10px",
                              borderRadius: 6,
                              border: "1px solid var(--md-rule-strong)",
                              background: "var(--md-bg)",
                              color: "var(--md-fg)",
                              fontSize: "0.82rem",
                            }}
                          >
                            {!primaryRole && <option value="">No role assigned</option>}
                            {roles
                              .filter((r) => isCurrentOwner || r.key !== "owner" || r.key === primaryRole)
                              .map((r) => (
                                <option key={r.key} value={r.key}>
                                  {r.name}
                                </option>
                              ))}
                          </select>
                        </td>

                        <td style={{ padding: "12px 8px" }}>
                          <span
                            style={{
                              display: "inline-block",
                              padding: "3px 8px",
                              borderRadius: 999,
                              fontSize: "0.72rem",
                              fontWeight: 600,
                              background: "var(--md-bg-raised)",
                              border: `1px solid ${u.isActive ? "var(--md-success)" : "var(--md-danger)"}`,
                              color: u.isActive ? "var(--md-emerald-deep)" : "var(--md-danger)",
                            }}
                          >
                            {u.isActive ? "Active" : "Suspended"}
                          </span>
                        </td>

                        <td style={{ padding: "12px 8px", color: "var(--md-fg-secondary)", fontSize: "0.78rem" }}>
                          {u.lastLoginAt
                            ? new Date(u.lastLoginAt).toLocaleString()
                            : "Never signed in"}
                        </td>

                        <td style={{ padding: "12px 8px", textAlign: "right" }}>
                          <div style={{ display: "inline-flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
                            <button
                              type="button"
                              disabled={isBusy || !canModifyTarget}
                              onClick={() => {
                                setResetPasswordUserId(resetPasswordUserId === u.id ? null : u.id);
                                setResetPasswordValue("");
                                setResetPasswordConfirm("");
                                setShowResetPassword(false);
                              }}
                              style={{
                                padding: "5px 10px",
                                borderRadius: 6,
                                border: "1px solid var(--md-rule-strong)",
                                background: "var(--md-bg-raised)",
                                color: "var(--md-emerald-deep)",
                                fontSize: "0.75rem",
                                fontWeight: 600,
                                cursor: isBusy || !canModifyTarget ? "not-allowed" : "pointer",
                              }}
                            >
                              Set Password
                            </button>

                            <button
                              type="button"
                              disabled={isBusy || isSelf || !canModifyTarget}
                              onClick={() =>
                                void handleUpdateUser(
                                  u.id,
                                  { isActive: !u.isActive },
                                  `${u.isActive ? "Suspended" : "Reactivated"} ${u.email}.`,
                                )
                              }
                              style={{
                                padding: "5px 10px",
                                borderRadius: 6,
                                border: "1px solid var(--md-rule-strong)",
                                background: "var(--md-bg)",
                                color: u.isActive ? "var(--md-gold-antique)" : "var(--md-emerald-deep)",
                                fontSize: "0.75rem",
                                fontWeight: 600,
                                cursor: isBusy || isSelf || !canModifyTarget ? "not-allowed" : "pointer",
                                opacity: isSelf || !canModifyTarget ? 0.5 : 1,
                              }}
                            >
                              {u.isActive ? "Suspend" : "Activate"}
                            </button>

                            <button
                              type="button"
                              disabled={isBusy || isSelf || !canModifyTarget}
                              onClick={() => void handleRevokeUser(u)}
                              style={{
                                padding: "5px 10px",
                                borderRadius: 6,
                                border: "1px solid var(--md-danger)",
                                background: "var(--md-bg)",
                                color: "var(--md-danger)",
                                fontSize: "0.75rem",
                                fontWeight: 600,
                                cursor: isBusy || isSelf || !canModifyTarget ? "not-allowed" : "pointer",
                                opacity: isSelf || !canModifyTarget ? 0.5 : 1,
                              }}
                            >
                              Revoke
                            </button>
                          </div>
                        </td>
                      </tr>

                      {resetPasswordUserId === u.id && (
                        <tr style={{ background: "var(--md-bg-raised)", borderBottom: "1px solid var(--md-rule)" }}>
                          <td colSpan={5} style={{ padding: "12px 14px" }}>
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                if (resetPasswordValue.length < 12) return;
                                if (resetPasswordValue !== resetPasswordConfirm) return;
                                void handleUpdateUser(
                                  u.id,
                                  { password: resetPasswordValue },
                                  `Updated password for ${u.email}.`,
                                  u.email,
                                );
                              }}
                              style={{ display: "flex", flexDirection: "column", gap: 10 }}
                            >
                              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                                <span style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--md-emerald-deep)" }}>
                                  Set password for {u.email}:
                                </span>
                                <input
                                  type={showResetPassword ? "text" : "password"}
                                  value={resetPasswordValue}
                                  onChange={(e) => setResetPasswordValue(e.target.value)}
                                  placeholder="New password (min 12 chars)"
                                  autoComplete="new-password"
                                  style={{
                                    padding: "6px 10px",
                                    borderRadius: 6,
                                    border: "1px solid var(--md-rule-strong)",
                                    background: "var(--md-bg)",
                                    color: "var(--md-fg)",
                                    fontSize: "0.82rem",
                                    minWidth: 210,
                                  }}
                                />
                                <input
                                  type={showResetPassword ? "text" : "password"}
                                  value={resetPasswordConfirm}
                                  onChange={(e) => setResetPasswordConfirm(e.target.value)}
                                  placeholder="Confirm password"
                                  autoComplete="new-password"
                                  style={{
                                    padding: "6px 10px",
                                    borderRadius: 6,
                                    border: "1px solid var(--md-rule-strong)",
                                    background: "var(--md-bg)",
                                    color: "var(--md-fg)",
                                    fontSize: "0.82rem",
                                    minWidth: 190,
                                  }}
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowResetPassword((v) => !v)}
                                  style={{
                                    padding: "6px 10px",
                                    borderRadius: 6,
                                    border: "1px solid var(--md-rule-strong)",
                                    background: "var(--md-bg)",
                                    color: "var(--md-fg)",
                                    fontSize: "0.75rem",
                                    fontWeight: 600,
                                    cursor: "pointer",
                                  }}
                                >
                                  {showResetPassword ? "Hide" : "Show"}
                                </button>
                                <button
                                  type="submit"
                                  disabled={
                                    isBusy ||
                                    resetPasswordValue.length < 12 ||
                                    resetPasswordValue !== resetPasswordConfirm
                                  }
                                  style={{
                                    padding: "6px 12px",
                                    borderRadius: 6,
                                    border: "none",
                                    background: "var(--md-emerald-deep)",
                                    color: "var(--md-fg-inverse)",
                                    fontSize: "0.78rem",
                                    fontWeight: 600,
                                    cursor:
                                      isBusy ||
                                      resetPasswordValue.length < 12 ||
                                      resetPasswordValue !== resetPasswordConfirm
                                        ? "not-allowed"
                                        : "pointer",
                                    opacity:
                                      isBusy ||
                                      resetPasswordValue.length < 12 ||
                                      resetPasswordValue !== resetPasswordConfirm
                                        ? 0.55
                                        : 1,
                                  }}
                                >
                                  Save Password
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void handleUpdateUser(
                                      u.id,
                                      { generatePassword: true },
                                      `Generated a new password for ${u.email}.`,
                                      u.email,
                                    )
                                  }
                                  style={{
                                    padding: "6px 12px",
                                    borderRadius: 6,
                                    border: "1px solid var(--md-emerald-deep)",
                                    background: "var(--md-bg)",
                                    color: "var(--md-emerald-deep)",
                                    fontSize: "0.78rem",
                                    fontWeight: 600,
                                    cursor: isBusy ? "wait" : "pointer",
                                  }}
                                >
                                  Generate Random
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setResetPasswordUserId(null);
                                    setResetPasswordValue("");
                                    setResetPasswordConfirm("");
                                    setShowResetPassword(false);
                                  }}
                                  style={{
                                    padding: "6px 10px",
                                    borderRadius: 6,
                                    border: "1px solid var(--md-rule-strong)",
                                    background: "var(--md-bg)",
                                    color: "var(--md-fg)",
                                    fontSize: "0.78rem",
                                    cursor: "pointer",
                                  }}
                                >
                                  Cancel
                                </button>
                              </div>
                              {(resetPasswordValue.length > 0 || resetPasswordConfirm.length > 0) && (
                                <div style={{ fontSize: "0.75rem", color: "var(--md-fg-secondary)" }}>
                                  {resetPasswordValue.length < 12 ? (
                                    <span style={{ color: "var(--md-danger)" }}>
                                      Minimum 12 characters ({resetPasswordValue.length}/12)
                                    </span>
                                  ) : resetPasswordValue !== resetPasswordConfirm ? (
                                    <span style={{ color: "var(--md-danger)" }}>Passwords do not match</span>
                                  ) : (
                                    <span style={{ color: "var(--md-emerald-deep)", fontWeight: 600 }}>
                                      Password ready to save
                                    </span>
                                  )}
                                </div>
                              )}
                            </form>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
