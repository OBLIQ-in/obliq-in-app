"use client";

import { useState } from "react";
import { Check, Copy, Link, Plus, X } from "lucide-react";
import { useShareLinks } from "@/lib/use-share-links";
import { SectionHeader, Status } from "@/components/dashboard/ui";
import type { NewShareLink } from "@/types/share";

function fmt(iso: string) {
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function fmtDateTime(iso: string) {
  return new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }
  return (
    <button className="icon-button" onClick={copy} aria-label="Copy link">
      {copied ? <Check size={14} /> : <Copy size={14} />}
    </button>
  );
}

function NewLinkBanner({
  link,
  onDismiss,
}: {
  link: NewShareLink;
  onDismiss: () => void;
}) {
  const url = `${window.location.origin}${link.path}`;
  return (
    <div className="share-new-banner" role="alert">
      <div className="share-new-banner-row">
        <Link size={14} />
        <span>Link created — copy it now. It won&apos;t be shown again.</span>
        <button
          className="icon-button"
          onClick={onDismiss}
          aria-label="Dismiss"
        >
          <X size={14} />
        </button>
      </div>
      <div className="share-new-banner-url">
        <code>{url}</code>
        <CopyButton text={url} />
      </div>
    </div>
  );
}

type PendingAction = { id: string; kind: "revoke" | "regenerate" };

const confirmCopy = {
  revoke: {
    question: "Revoke this link?",
    confirm: "Yes, revoke",
    busy: "Revoking…",
  },
  regenerate: {
    question: "Replace this link? The current one stops working.",
    confirm: "Yes, regenerate",
    busy: "Regenerating…",
  },
};

function ConfirmAction({
  kind,
  onConfirm,
  onCancel,
  busy,
}: {
  kind: PendingAction["kind"];
  onConfirm: () => void;
  onCancel: () => void;
  busy: boolean;
}) {
  const copy = confirmCopy[kind];
  return (
    <span className="share-revoke-confirm">
      {copy.question}{" "}
      <button
        className="share-inline-btn share-inline-btn--danger"
        onClick={onConfirm}
        disabled={busy}
      >
        {busy ? copy.busy : copy.confirm}
      </button>{" "}
      <button className="share-inline-btn" onClick={onCancel}>
        Cancel
      </button>
    </span>
  );
}

export function ShareLinksPanel({ engagementId }: { engagementId: string }) {
  const { links, loading, error, reload, create, revoke, regenerate } =
    useShareLinks(engagementId);
  const [creating, setCreating] = useState(false);
  const [expiresInDays, setExpiresInDays] = useState(7);
  const [createError, setCreateError] = useState("");
  const [newLink, setNewLink] = useState<NewShareLink | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState("");

  async function handleCreate() {
    setCreating(true);
    setCreateError("");
    setNewLink(null);
    try {
      setNewLink(await create(expiresInDays));
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : "Failed to create link.",
      );
    } finally {
      setCreating(false);
    }
  }

  async function handleConfirm({ id, kind }: PendingAction) {
    setActing(true);
    setActionError("");
    try {
      if (kind === "revoke") {
        await revoke(id);
      } else {
        setNewLink(null);
        setNewLink(await regenerate(id, expiresInDays));
      }
      setPending(null);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : `Failed to ${kind} link.`,
      );
    } finally {
      setActing(false);
    }
  }

  return (
    <section className="panel page-panel">
      <SectionHeader
        title="Client share links"
        description="Links let clients access this engagement's workspace."
      />

      <div className="share-create-row">
        <label className="share-expiry-label">
          Expires in
          <select
            value={expiresInDays}
            onChange={(e) => setExpiresInDays(Number(e.target.value))}
            className="share-expiry-select"
          >
            {[1, 3, 7, 14, 30].map((d) => (
              <option key={d} value={d}>
                {d} {d === 1 ? "day" : "days"}
              </option>
            ))}
          </select>
        </label>
        <button
          className="primary-button"
          onClick={handleCreate}
          disabled={creating}
        >
          <Plus size={14} />
          {creating ? "Generating…" : "Generate link"}
        </button>
      </div>

      {createError && (
        <p className="share-error" role="alert">
          {createError}
        </p>
      )}

      {newLink && (
        <NewLinkBanner link={newLink} onDismiss={() => setNewLink(null)} />
      )}

      {actionError && (
        <p className="share-error" role="alert">
          {actionError}
        </p>
      )}

      {loading ? (
        <p className="share-empty">Loading…</p>
      ) : error ? (
        <p className="share-error" role="alert">
          {error}{" "}
          <button className="share-inline-btn" onClick={reload}>
            Retry
          </button>
        </p>
      ) : links.length === 0 ? (
        <p className="share-empty">No links yet.</p>
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Status</th>
                <th>Created by</th>
                <th>Created</th>
                <th>Expires</th>
                <th>Last accessed</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {links.map((link) => (
                <tr key={link.id}>
                  <td>
                    <Status value={link.state} />
                  </td>
                  <td>{link.createdBy}</td>
                  <td>{fmt(link.createdAt)}</td>
                  <td>{fmtDateTime(link.expiresAt)}</td>
                  <td>
                    {link.lastUsedAt ? fmtDateTime(link.lastUsedAt) : "Never"}
                  </td>
                  <td>
                    {link.state === "active" &&
                      (pending?.id === link.id ? (
                        <ConfirmAction
                          kind={pending.kind}
                          onConfirm={() => handleConfirm(pending)}
                          onCancel={() => setPending(null)}
                          busy={acting}
                        />
                      ) : (
                        <span className="share-row-actions">
                          <button
                            className="share-inline-btn"
                            onClick={() =>
                              setPending({ id: link.id, kind: "regenerate" })
                            }
                          >
                            Regenerate
                          </button>
                          <button
                            className="share-inline-btn share-inline-btn--danger"
                            onClick={() =>
                              setPending({ id: link.id, kind: "revoke" })
                            }
                          >
                            Revoke
                          </button>
                        </span>
                      ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
