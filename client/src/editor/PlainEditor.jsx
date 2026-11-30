import { useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import { validParticipantColor } from "../../../shared/presence.mjs";

function cursorLocation(value, text) {
  const location = (offset) => {
    const before = text.slice(0, offset),
      lines = before.split("\n");
    return { line: lines.length, column: lines.at(-1).length + 1 };
  };
  const start = location(value.start),
    end = location(value.end);
  return start.line === end.line && start.column === end.column
    ? `${start.line}:${start.column}`
    : `${start.line}:${start.column}–${end.line}:${end.column}`;
}

export default function PlainEditor({
  doc,
  readOnly = false,
  fontSize = 15,
  wordWrap = true,
  awareness,
  user,
}) {
  const input = useRef(),
    timer = useRef(),
    [peers, setPeers] = useState([]);
  useEffect(() => {
    const area = input.current,
      text = doc.getText("code");
    let selection;
    area.value = text.toString();
    const before = (transaction) => {
      selection =
        transaction.origin !== area && document.activeElement === area
          ? {
              start: Y.createRelativePositionFromTypeIndex(text, area.selectionStart, -1),
              end: Y.createRelativePositionFromTypeIndex(text, area.selectionEnd, -1),
              direction: area.selectionDirection,
            }
          : null;
    };
    const update = (_event, transaction) => {
      if (transaction.origin === area) return;
      area.value = text.toString();
      if (selection) {
        const start = Y.createAbsolutePositionFromRelativePosition(selection.start, doc),
          end = Y.createAbsolutePositionFromRelativePosition(selection.end, doc);
        if (start && end) area.setSelectionRange(start.index, end.index, selection.direction);
      }
    };
    const change = () => {
      const old = text.toString(),
        next = area.value;
      let left = 0,
        right = 0;
      while (left < old.length && left < next.length && old[left] === next[left]) left++;
      while (
        right < old.length - left &&
        right < next.length - left &&
        old[old.length - 1 - right] === next[next.length - 1 - right]
      )
        right++;
      doc.transact(() => {
        text.delete(left, old.length - left - right);
        text.insert(left, next.slice(left, next.length - right));
      }, area);
    };
    doc.on("beforeTransaction", before);
    text.observe(update);
    area.addEventListener("input", change);
    return () => {
      doc.off("beforeTransaction", before);
      text.unobserve(update);
      area.removeEventListener("input", change);
    };
  }, [doc]);
  useEffect(() => {
    if (!awareness) return;
    const area = input.current;
    const publish = () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        if (!readOnly)
          awareness.setLocalStateField("plainCursor", {
            start: area.selectionStart,
            end: area.selectionEnd,
            direction: area.selectionDirection === "backward" ? "rtl" : "ltr",
          });
      }, 140);
    };
    const sync = () => {
      const next = [];
      for (const [clientId, state] of awareness.getStates()) {
        if (
          clientId === awareness.clientID ||
          state?.user?.id === user?.id ||
          !state.user?.name ||
          !validParticipantColor(state.user.color)
        )
          continue;
        const text = doc.getText("code");
        let cursor = state.plainCursor;
        if (!cursor && state.selection?.anchor && state.selection?.head) {
          const anchor = Y.createAbsolutePositionFromRelativePosition(state.selection.anchor, doc),
            head = Y.createAbsolutePositionFromRelativePosition(state.selection.head, doc);
          if (anchor?.type === text && head?.type === text)
            cursor = {
              start: Math.min(anchor.index, head.index),
              end: Math.max(anchor.index, head.index),
              direction: anchor.index <= head.index ? "ltr" : "rtl",
            };
        }
        if (!cursor) continue;
        next.push({
          id: `${state.user.id}:${clientId}`,
          name: state.user.name,
          color: state.user.color,
          location: cursorLocation(cursor, text.toString()),
        });
      }
      next.sort((a, b) => a.name.localeCompare(b.name));
      setPeers(next);
    };
    area.addEventListener("select", publish);
    area.addEventListener("input", publish);
    area.addEventListener("focus", publish);
    awareness.on("update", sync);
    sync();
    publish();
    return () => {
      clearTimeout(timer.current);
      area.removeEventListener("select", publish);
      area.removeEventListener("input", publish);
      area.removeEventListener("focus", publish);
      awareness.off("update", sync);
      awareness.setLocalStateField("plainCursor", null);
    };
  }, [doc, awareness, user?.id, readOnly]);
  return (
    <div className="cn-plain-editor" style={{ "--cn-plain-presence-height": peers.length ? "40px" : "0px" }}>
      {peers.length > 0 && (
        <div className="cn-plain-presence" aria-label="Teammate cursor positions">
          <span className="cn-section-label">LIVE CURSORS</span>
          <div className="cn-plain-presence-list">
            {peers.map((peer) => (
              <span
                className="cn-participant-chip"
                key={peer.id}
                style={{ "--cn-participant-color": peer.color }}
              >
                <i aria-hidden="true" />
                <strong>{peer.name}</strong>
                <small>{peer.location}</small>
              </span>
            ))}
          </div>
          <span className="cn-plain-presence-note">Plain editor · positions listed here</span>
        </div>
      )}
      <textarea
        ref={input}
        readOnly={readOnly}
        className="code-area cn-plain-code-area"
        aria-label="Shared Python code"
        spellCheck="false"
        wrap={wordWrap ? "soft" : "off"}
        style={{
          fontSize,
          lineHeight: `${Math.round(fontSize * 1.65)}px`,
          whiteSpace: wordWrap ? "pre-wrap" : "pre",
        }}
        defaultValue={doc.getText("code").toString()}
      />
    </div>
  );
}
