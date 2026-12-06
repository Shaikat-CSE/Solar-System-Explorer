"use client";

import { useEffect, useMemo, useState } from "react";
import { useStore } from "../store";
import { BODIES, MOONS_BY_PLANET, TREE_ROOTS, isProvisional } from "../scene/registry";

function BodyRow({
  id,
  depth,
  onToggle,
  expanded,
}: {
  id: string;
  depth: number;
  onToggle?: (id: string) => void;
  expanded?: boolean;
}) {
  const info = BODIES[id];
  const selectedId = useStore((s) => s.selectedId);
  const selectAndFocus = useStore((s) => s.selectAndFocus);
  const select = useStore((s) => s.select);
  if (!info) return null;

  const isSel = selectedId === id;
  const prov = isProvisional(id);
  const hasMoons =
    (info.kind === "planet" || info.kind === "dwarf") &&
    (MOONS_BY_PLANET[id]?.length ?? 0) > 0;

  const activate = () => {
    if (info.noOrbit) select(id);
    else selectAndFocus(id);
    if (hasMoons && onToggle && expanded === false) onToggle(id);
  };

  return (
    <>
      <button
        type="button"
        className={isSel ? "tree-row sel" : "tree-row"}
        style={{ paddingLeft: 8 + depth * 14 }}
        onClick={activate}
        title={info.noOrbit ? "No published orbit — select only" : undefined}
      >
        {hasMoons && onToggle ? (
          <span
            className="caret"
            onClick={(e) => {
              e.stopPropagation();
              onToggle(id);
            }}
          >
            {expanded ? "▾" : "▸"}
          </span>
        ) : (
          <span className="caret-spacer" />
        )}
        <span
          className="dot"
          style={{
            background: info.color,
            width: info.kind === "moon" ? 5 : 8,
            height: info.kind === "moon" ? 5 : 8,
          }}
        />
        <span className="tree-name">{info.name}</span>
        {prov && <span className="chip">prov.</span>}
        {info.moonCountJpl != null && info.moonCountJpl > 0 && (
          <span className="badge mono" title={`${info.moonCountJpl} moons in the JPL catalog`}>
            {info.moonCountJpl}
          </span>
        )}
      </button>
      {hasMoons && expanded &&
        (MOONS_BY_PLANET[id] ?? []).map((m) => (
          <BodyRow key={m.id} id={m.id} depth={depth + 1} />
        ))}
    </>
  );
}

export default function ExplorerPanel() {
  const explorerOpen = useStore((s) => s.explorerOpen);
  const focusId = useStore((s) => s.focusId);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  // Auto-expand the focused body's system.
  useEffect(() => {
    const info = BODIES[focusId];
    if (!info) return;
    const ids: string[] = [];
    if (info.kind === "planet" || info.kind === "dwarf") ids.push(focusId);
    if (info.parentId && info.parentId !== "sun") ids.push(info.parentId);
    if (ids.length === 0) return;
    setExpanded((prev) => {
      let changed = false;
      const next = new Set(prev);
      for (const id of ids) {
        if (!next.has(id)) {
          next.add(id);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [focusId]);

  const toggle = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    return Object.values(BODIES)
      .filter(
        (b) =>
          b.name.toLowerCase().includes(q) || b.id.toLowerCase().includes(q),
      )
      .slice(0, 80);
  }, [query]);

  if (!explorerOpen) return null;

  return (
    <aside className="panel explorer-panel">
      <div className="panel-head">
        <span className="panel-title">Explorer</span>
      </div>
      <input
        type="search"
        className="search-input"
        placeholder="Search 470 bodies…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="tree">
        {results ? (
          results.length > 0 ? (
            results.map((b) => (
              <BodyRow key={b.id} id={b.id} depth={0} />
            ))
          ) : (
            <div className="panel-hint">No matches.</div>
          )
        ) : (
          TREE_ROOTS.map((id) => (
            <BodyRow
              key={id}
              id={id}
              depth={0}
              expanded={expanded.has(id)}
              onToggle={toggle}
            />
          ))
        )}
      </div>
    </aside>
  );
}