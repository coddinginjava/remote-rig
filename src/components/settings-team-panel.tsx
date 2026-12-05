"use client";

import { useState, type FormEvent } from "react";
import { UserPlus } from "lucide-react";
import {
  ROLE_LABELS,
  type Rig,
  type Role,
  type UserProfile,
} from "@/lib/domain/contracts";

interface SettingsTeamPanelProps {
  initialUsers: UserProfile[];
  canManageUsers: boolean;
  tenantRigs: Rig[];
}

export function SettingsTeamPanel({
  initialUsers,
  canManageUsers,
  tenantRigs,
}: SettingsTeamPanelProps) {
  const [users, setUsers] = useState<UserProfile[]>(initialUsers);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<
    "technician" | "rig_supervisor" | "remote_expert" | "customer_billing_admin"
  >("technician");
  const [assignedRigId, setAssignedRigId] = useState<string>(
    tenantRigs[0]?.rigId ?? ""
  );
  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const rigNameById = Object.fromEntries(
    tenantRigs.map((r) => [r.rigId, r.rigName])
  );

  async function handleAssignSupervisorRig(userId: string, nextRigId: string) {
    setError(null);
    setSuccess(null);
    setUpdatingUserId(userId);
    try {
      const res = await fetch("/api/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, assignedRigId: nextRigId }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json?.error?.message ?? "Failed to update supervisor rig.");
      }
      const updated = json.data.user as UserProfile;
      setUsers((prev) =>
        prev.map((u) => (u.userId === updated.userId ? updated : u))
      );
      setSuccess(
        `Assigned ${updated.name} to ${rigNameById[nextRigId] ?? nextRigId}.`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to reassign supervisor rig."
      );
    } finally {
      setUpdatingUserId(null);
    }
  }

  async function handleProvisionUser(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          password,
          role,
          ...(role === "rig_supervisor" ? { assignedRigId } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json?.error?.message ?? "Failed to provision user.");
      }
      setUsers((prev) => [...prev, json.data.user as UserProfile]);
      setName("");
      setEmail("");
      setPassword("");
      setSuccess(`Provisioned ${json.data.user.email} as ${ROLE_LABELS[role]}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create user.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="surface-panel p-5 space-y-4">
        <div className="flex items-center justify-between hairline-b pb-3">
          <div>
            <div className="font-dot text-xs text-[var(--ink-secondary)] uppercase">
              TENANT DIRECTORY
            </div>
            <h2 className="text-base font-medium mt-0.5">
              Authorized Organization Members
            </h2>
          </div>
          <span className="font-mono-tech text-xs text-[var(--ink-secondary)]">
            {users.length} {users.length === 1 ? "USER" : "USERS"}
          </span>
        </div>

        {/* Mobile Stacked Member Cards */}
        <div className="sm:hidden divide-y divide-[var(--border-hairline)]">
          {users.map((member) => (
            <div key={member.userId} className="py-3 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium truncate">{member.name}</span>
                <span className="font-mono-tech text-[10px] uppercase px-2 py-0.5 rounded-[2px] border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] shrink-0">
                  {ROLE_LABELS[member.role as Role]}
                </span>
              </div>
              <div className="font-mono-tech text-xs text-[var(--ink-secondary)] truncate">
                {member.email}
                {member.role === "rig_supervisor" && member.assignedRigId
                  ? ` · ${rigNameById[member.assignedRigId] ?? member.assignedRigId}`
                  : ""}
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Member Table */}
        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="hairline-b text-[11px] font-mono-tech uppercase text-[var(--ink-secondary)]">
                <th className="py-2 pr-4 font-normal">Name</th>
                <th className="py-2 pr-4 font-normal">Email</th>
                <th className="py-2 pr-4 font-normal">Role</th>
                <th className="py-2 pr-4 font-normal">Rig Scope</th>
                <th className="py-2 font-normal text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)] text-sm">
              {users.map((member) => (
                <tr key={member.userId}>
                  <td className="py-3 pr-4 font-medium">{member.name}</td>
                  <td className="py-3 pr-4 font-mono-tech text-xs text-[var(--ink-secondary)]">
                    {member.email}
                  </td>
                  <td className="py-3 pr-4">
                    <span className="font-mono-tech text-[11px] uppercase px-2 py-0.5 rounded-[2px] border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)]">
                      {ROLE_LABELS[member.role as Role]}
                    </span>
                  </td>
                  <td className="py-3 pr-4 font-mono-tech text-xs">
                    {member.role === "rig_supervisor" ? (
                      canManageUsers && tenantRigs.length > 0 ? (
                        <select
                          aria-label={`Assigned rig for ${member.name}`}
                          disabled={updatingUserId === member.userId}
                          value={member.assignedRigId ?? ""}
                          onChange={(e) =>
                            handleAssignSupervisorRig(member.userId, e.target.value)
                          }
                          className="h-8 px-2 rounded-[2px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-xs font-mono-tech"
                        >
                          {!member.assignedRigId && (
                            <option value="" disabled>
                              Select Rig...
                            </option>
                          )}
                          {tenantRigs.map((r) => (
                            <option key={r.rigId} value={r.rigId}>
                              {r.rigName}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span>
                          {member.assignedRigId
                            ? (rigNameById[member.assignedRigId] ?? member.assignedRigId)
                            : "UNASSIGNED"}
                        </span>
                      )
                    ) : member.role === "customer_billing_admin" ? (
                      <span className="text-[var(--ink-secondary)]">ALL RIGS</span>
                    ) : (
                      <span className="text-[var(--ink-secondary)]">—</span>
                    )}
                  </td>
                  <td className="py-3 text-right font-mono-tech text-xs uppercase">
                    {member.active ? "ACTIVE" : "DISABLED"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {canManageUsers && (
        <div className="surface-panel p-5 space-y-4">
          <div className="flex items-center gap-2 hairline-b pb-3">
            <UserPlus className="h-4 w-4 text-[var(--ink-secondary)]" strokeWidth={1.5} />
            <h2 className="text-base font-medium">
              Provision Team Member (Same Tenant)
            </h2>
          </div>

          <form
            onSubmit={handleProvisionUser}
            className="grid grid-cols-1 sm:grid-cols-2 gap-4"
          >
            <div className="space-y-1.5">
              <label
                htmlFor="member-name"
                className="block text-[11px] font-mono-tech uppercase text-[var(--ink-secondary)]"
              >
                Full Name
              </label>
              <input
                id="member-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Karthik Raman"
                className="w-full h-10 px-3 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-sm focus:outline-none focus:border-[var(--border-strong)]"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="member-email"
                className="block text-[11px] font-mono-tech uppercase text-[var(--ink-secondary)]"
              >
                Email
              </label>
              <input
                id="member-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tech@offshore-rig.com"
                className="w-full h-10 px-3 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-sm focus:outline-none focus:border-[var(--border-strong)]"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="member-password"
                className="block text-[11px] font-mono-tech uppercase text-[var(--ink-secondary)]"
              >
                Initial Password
              </label>
              <input
                id="member-password"
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="w-full h-10 px-3 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-sm focus:outline-none focus:border-[var(--border-strong)]"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="member-role"
                className="block text-[11px] font-mono-tech uppercase text-[var(--ink-secondary)]"
              >
                Assigned Role
              </label>
              <select
                id="member-role"
                value={role}
                onChange={(e) =>
                  setRole(
                    e.target.value as
                      | "technician"
                      | "rig_supervisor"
                      | "remote_expert"
                      | "customer_billing_admin"
                  )
                }
                className="w-full h-10 px-3 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-sm focus:outline-none focus:border-[var(--border-strong)]"
              >
                <option value="technician">Rig Technician</option>
                <option value="rig_supervisor">Rig Supervisor (1 Rig)</option>
                <option value="remote_expert">Remote Expert</option>
                <option value="customer_billing_admin">Billing Admin (All Rigs)</option>
              </select>
            </div>

            {role === "rig_supervisor" && (
              <div className="sm:col-span-2 space-y-1.5">
                <label
                  htmlFor="member-rig"
                  className="block text-[11px] font-mono-tech uppercase text-[var(--ink-secondary)]"
                >
                  Assigned Rig (Single Rig Only)
                </label>
                <select
                  id="member-rig"
                  required
                  value={assignedRigId}
                  onChange={(e) => setAssignedRigId(e.target.value)}
                  className="w-full h-10 px-3 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-sm font-mono-tech focus:outline-none focus:border-[var(--border-strong)]"
                >
                  {tenantRigs.length === 0 ? (
                    <option value="">No rigs registered yet</option>
                  ) : (
                    tenantRigs.map((r) => (
                      <option key={r.rigId} value={r.rigId}>
                        {r.rigName} — {r.location}
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="sm:col-span-2 p-3 rounded-[3px] border border-[var(--accent-red)] bg-[var(--bg-surface-alt)] text-xs font-mono-tech text-[var(--accent-red)]"
              >
                {error}
              </div>
            )}

            {success && (
              <div className="sm:col-span-2 p-3 rounded-[3px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] text-xs font-mono-tech text-[var(--ink-primary)]">
                {success}
              </div>
            )}

            <div className="sm:col-span-2 flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="rounded-full bg-[var(--ink-primary)] text-[var(--bg-canvas)] px-5 py-2.5 text-xs font-mono-tech uppercase tracking-wider font-medium hover:opacity-90 disabled:opacity-40 cursor-pointer"
              >
                {submitting ? "Provisioning..." : "Create Tenant User"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
