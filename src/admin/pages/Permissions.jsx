import { useEffect, useMemo, useState } from "react";
import Card from "../components/Card";
import Modal from "../components/Modal";
import { useAuth } from "../context/AuthContext.jsx";
import "../admin.css";

// Roles and what each may do.
//
// Only a Super Admin sees this page (the nav entry needs the "users" grant).
// Every change is enforced by the server, which re-reads the grants on each
// request — this screen only writes them.

function groupByName(catalogue) {
  const groups = new Map();
  for (const item of catalogue) {
    const key = item.group || "Other";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return [...groups.entries()];
}

export default function Permissions() {
  const { authGet, authSend, isSuperAdmin } = useAuth();
  const [roles, setRoles] = useState([]);
  const [catalogue, setCatalogue] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const data = await authGet("/api/roles");
      setRoles(Array.isArray(data?.data) ? data.data : []);
      setCatalogue(Array.isArray(data?.catalogue) ? data.catalogue : []);
    } catch (err) {
      setError(err.message || "Could not load roles.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const groups = useMemo(() => groupByName(catalogue), [catalogue]);

  async function save(form) {
    setBusy(true);
    setError("");
    try {
      if (form.id) {
        await authSend(`/api/roles/${form.id}`, "PUT", {
          name: form.name,
          description: form.description,
          permissions: form.permissions,
        });
      } else {
        await authSend("/api/roles", "POST", {
          name: form.name,
          description: form.description,
          permissions: form.permissions,
        });
      }
      setEditing(null);
      await load();
    } catch (err) {
      setError(err.message || "Could not save that role.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(role) {
    if (!confirm(`Delete the role "${role.name}"? This cannot be undone.`)) return;
    setError("");
    try {
      await authSend(`/api/roles/${role.id}`, "DELETE");
      await load();
    } catch (err) {
      setError(err.message || "Could not delete that role.");
    }
  }

  return (
    <>
      <div className="page-head">
        <h2>Roles &amp; Permissions</h2>
        <div className="page-head-actions">
          <button
            className="btn"
            onClick={() =>
              setEditing({ name: "", description: "", permissions: [] })
            }
            disabled={!isSuperAdmin}
          >
            Add role
          </button>
        </div>
      </div>

      {!isSuperAdmin && (
        <div className="login-notice">
          Only a Super Admin can change roles and permissions.
        </div>
      )}

      <Card>
        {loading ? (
          <div className="empty">Loading roles…</div>
        ) : error ? (
          <div className="empty">{error}</div>
        ) : (
          <table className="admin-table">
            <thead>
              <tr>
                <th>Role</th>
                <th>Description</th>
                <th>Sections</th>
                <th>Users</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {roles.map((role) => (
                <tr key={role.id}>
                  <td>
                    {role.name}
                    {role.isSystem && (
                      <span className="muted small"> — full access</span>
                    )}
                  </td>
                  <td className="muted small">{role.description || "—"}</td>
                  <td className="small">
                    {role.isSystem
                      ? "All sections"
                      : `${role.permissions.length} of ${catalogue.length}`}
                  </td>
                  <td className="small muted">{role.userCount}</td>
                  <td className="actions">
                    <button
                      className="btn secondary"
                      onClick={() => setEditing(role)}
                      disabled={role.isSystem || !isSuperAdmin}
                    >
                      Edit
                    </button>
                    <button
                      className="btn"
                      onClick={() => handleDelete(role)}
                      disabled={role.isSystem || !isSuperAdmin || role.userCount > 0}
                      title={
                        role.userCount > 0
                          ? "Move its users to another role first"
                          : undefined
                      }
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {editing && (
        <RoleForm
          role={editing}
          groups={groups}
          busy={busy}
          onCancel={() => setEditing(null)}
          onSave={save}
        />
      )}
    </>
  );
}

function RoleForm({ role, groups, busy, onCancel, onSave }) {
  const [name, setName] = useState(role.name || "");
  const [description, setDescription] = useState(role.description || "");
  const [checked, setChecked] = useState(new Set(role.permissions || []));

  function toggle(key) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleGroup(items, on) {
    setChecked((prev) => {
      const next = new Set(prev);
      for (const item of items) {
        if (on) next.add(item.key);
        else next.delete(item.key);
      }
      return next;
    });
  }

  return (
    <Modal onClose={onCancel}>
      <h3>{role.id ? "Edit role" : "New role"}</h3>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSave({
            id: role.id,
            name: name.trim(),
            description: description.trim(),
            permissions: [...checked],
          });
        }}
      >
        <div className="modal-scroll">
          <div className="form-row">
            <label>Role name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              placeholder="e.g. Library Editor"
            />
          </div>
          <div className="form-row">
            <label>Description</label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Shown next to the role name"
            />
          </div>

          <p className="field-help">
            Tick the sections this role may use. Someone with no sections ticked
            can sign in but will see only the dashboard.
          </p>

          {groups.map(([group, items]) => {
            const allOn = items.every((item) => checked.has(item.key));
            return (
              <div className="form-row" key={group}>
                <label>
                  {group}{" "}
                  <button
                    type="button"
                    className="btn secondary"
                    style={{ marginLeft: 8, padding: "2px 8px" }}
                    onClick={() => toggleGroup(items, !allOn)}
                  >
                    {allOn ? "Clear all" : "Select all"}
                  </button>
                </label>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
                    gap: 6,
                  }}
                >
                  {items.map((item) => (
                    <label key={item.key} style={{ display: "flex", gap: 8 }}>
                      <input
                        type="checkbox"
                        checked={checked.has(item.key)}
                        onChange={() => toggle(item.key)}
                      />
                      {item.label}
                    </label>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        <div className="modal-actions">
          <button type="button" className="btn secondary" onClick={onCancel}>
            Cancel
          </button>
          <button className="btn" type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
