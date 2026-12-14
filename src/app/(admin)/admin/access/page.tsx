import React from "react";
import { StaffAccessPanel } from "@/components/admin/StaffAccessPanel";

export const metadata = {
  title: "Access Control & Staff — Millennium Designs Admin",
};

export default function AdminAccessPage() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <div>
        <h1
          style={{
            margin: 0,
            fontFamily: "var(--md-font-display)",
            fontSize: "1.65rem",
            color: "var(--md-emerald-deep)",
          }}
        >
          Access Control &amp; Staff
        </h1>
        <p style={{ margin: "6px 0 0", fontSize: "0.9rem", color: "var(--md-fg-secondary)" }}>
          Manage who has administrative and CMS portal access, assign roles, suspend accounts, or revoke access.
        </p>
      </div>

      <StaffAccessPanel />
    </div>
  );
}
