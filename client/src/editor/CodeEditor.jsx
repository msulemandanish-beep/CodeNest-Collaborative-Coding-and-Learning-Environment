import { useEffect, useRef } from "react";
import Editor, { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor/esm/vs/editor/editor.api";
import * as Y from "yjs";
import "monaco-editor/esm/vs/basic-languages/python/python.contribution";
import EditorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker";
import { MonacoBinding } from "y-monaco";
import { validParticipantColor } from "../../../shared/presence.mjs";
self.MonacoEnvironment = { getWorker: () => new EditorWorker() };
loader.config({ monaco });

const DARK_THEME = "codenest-dark";
const LIGHT_THEME = "codenest-light";
let themesReady = false;
function registerThemes() {
  if (themesReady) return;
  monaco.editor.defineTheme(DARK_THEME, {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "comment", foreground: "7F9187", fontStyle: "italic" },
      { token: "keyword", foreground: "C7A7E8" },
      { token: "keyword.operator", foreground: "A7B8AF" },
      { token: "string", foreground: "A9D18E" },
      { token: "number", foreground: "E3B879" },
      { token: "type", foreground: "79C7BE" },
      { token: "type.identifier", foreground: "79C7BE" },
      { token: "function", foreground: "8FB9F2" },
      { token: "identifier.function", foreground: "8FB9F2" },
      { token: "variable", foreground: "DCE6E0" },
      { token: "variable.predefined", foreground: "79C7BE" },
      { token: "delimiter", foreground: "A0B0A8" },
    ],
    colors: {
      "editor.background": "#111915",
      "editor.foreground": "#DCE6E0",
      "editorLineNumber.foreground": "#62736A",
      "editorLineNumber.activeForeground": "#C0CEC6",
      "editorCursor.foreground": "#9FD1AE",
      "editor.selectionBackground": "#41675B66",
      "editor.inactiveSelectionBackground": "#33473F55",
      "editor.lineHighlightBackground": "#FFFFFF07",
      "editor.lineHighlightBorder": "#00000000",
      "editorIndentGuide.background1": "#27362E",
      "editorIndentGuide.activeBackground1": "#4B6256",
      "editorWidget.background": "#18231D",
      "editorWidget.border": "#34463B",
      "editorSuggestWidget.background": "#18231D",
      "editorSuggestWidget.border": "#34463B",
      "editorSuggestWidget.selectedBackground": "#263C31",
      "editorHoverWidget.background": "#18231D",
      "editorHoverWidget.border": "#34463B",
      "editorGutter.background": "#111915",
      "editorOverviewRuler.border": "#00000000",
      "scrollbarSlider.background": "#81928D22",
      "scrollbarSlider.hoverBackground": "#81928D44",
      "scrollbarSlider.activeBackground": "#81928D66",
      "minimap.background": "#111915",
      "peekViewEditor.background": "#16211B",
      "peekViewResult.background": "#18231D",
      "peekViewTitle.background": "#18231D",
      "peekView.border": "#34463B",
    },
  });
  monaco.editor.defineTheme(LIGHT_THEME, {
    base: "vs",
    inherit: true,
    rules: [
      { token: "comment", foreground: "718078", fontStyle: "italic" },
      { token: "keyword", foreground: "7652A6" },
      { token: "keyword.operator", foreground: "596A61" },
      { token: "string", foreground: "467B36" },
      { token: "number", foreground: "A7651F" },
      { token: "type", foreground: "19766C" },
      { token: "type.identifier", foreground: "19766C" },
      { token: "function", foreground: "2F67A8" },
      { token: "identifier.function", foreground: "2F67A8" },
      { token: "variable", foreground: "27343C" },
      { token: "variable.predefined", foreground: "19766C" },
      { token: "delimiter", foreground: "687984" },
    ],
    colors: {
      "editor.background": "#FBFCFA",
      "editor.foreground": "#27343C",
      "editorLineNumber.foreground": "#9AA69F",
      "editorLineNumber.activeForeground": "#5B6B63",
      "editorCursor.foreground": "#2F6B4F",
      "editor.selectionBackground": "#9ACD7B55",
      "editor.inactiveSelectionBackground": "#D8E5D955",
      "editor.lineHighlightBackground": "#263E2C08",
      "editor.lineHighlightBorder": "#00000000",
      "editorIndentGuide.background1": "#E2E8E2",
      "editorIndentGuide.activeBackground1": "#B6C5B8",
      "editorWidget.background": "#FFFFFF",
      "editorWidget.border": "#D9E2DA",
      "editorSuggestWidget.background": "#FFFFFF",
      "editorSuggestWidget.border": "#D9E2DA",
      "editorSuggestWidget.selectedBackground": "#EAF2E7",
      "editorHoverWidget.background": "#FFFFFF",
      "editorHoverWidget.border": "#D9E2DA",
      "editorGutter.background": "#FBFCFA",
      "editorOverviewRuler.border": "#00000000",
      "scrollbarSlider.background": "#5E746622",
      "scrollbarSlider.hoverBackground": "#5E746644",
      "scrollbarSlider.activeBackground": "#5E746666",
      "minimap.background": "#FBFCFA",
      "peekViewEditor.background": "#F5F8F4",
      "peekViewResult.background": "#FFFFFF",
      "peekViewTitle.background": "#FFFFFF",
      "peekView.border": "#D9E2DA",
    },
  });
  themesReady = true;
}

function remoteRules(awareness, userId) {
  if (!awareness) return "";
  return [...awareness.getStates()]
    .flatMap(([clientId, state]) => {
      if (
        clientId === awareness.clientID ||
        state?.user?.id === userId ||
        !validParticipantColor(state?.user?.color)
      )
        return [];
      const color = state.user.color,
        selection = `.yRemoteSelection-${clientId}`,
        head = `.yRemoteSelectionHead-${clientId}`;
      return [
        `${selection}{background-color:color-mix(in srgb,${color} 24%,transparent)!important;}`,
        `${head}{background-color:${color}!important;border-left-color:${color}!important;border-right-color:${color}!important;width:0!important;}`,
      ];
    })
    .join("\n");
}

function selectionRange(selection, doc) {
  if (!selection?.anchor || !selection?.head) return null;
  const type = doc.getText("code"),
    anchor = Y.createAbsolutePositionFromRelativePosition(selection.anchor, doc),
    head = Y.createAbsolutePositionFromRelativePosition(selection.head, doc);
  if (!anchor || !head || anchor.type !== type || head.type !== type) return null;
  return {
    start: Math.min(anchor.index, head.index),
    end: Math.max(anchor.index, head.index),
    head: head.index,
  };
}

function participantAt(awareness, doc, userId, position) {
  if (!awareness) return null;
  const text = doc.getText("code").toString(),
    lineStarts = [0];
  for (let index = 0; index < text.length; index++)
    if (text.charCodeAt(index) === 10) lineStarts.push(index + 1);
  const toPosition = (index) => {
    let low = 0,
      high = lineStarts.length - 1;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (lineStarts[mid] <= index) low = mid;
      else high = mid - 1;
    }
    return { lineNumber: low + 1, column: index - lineStarts[low] + 1 };
  };
  let best = null;
  for (const [clientId, state] of awareness.getStates()) {
    if (
      clientId === awareness.clientID ||
      state?.user?.id === userId ||
      !state.user?.name ||
      !validParticipantColor(state.user.color)
    )
      continue;
    const range = selectionRange(state.selection, doc);
    if (!range) continue;
    const start = toPosition(range.start),
      end = toPosition(range.end),
      head = toPosition(range.head);
    const inside =
      (position.lineNumber > start.lineNumber && position.lineNumber < end.lineNumber) ||
      (position.lineNumber === start.lineNumber &&
        position.lineNumber === end.lineNumber &&
        position.column >= start.column &&
        position.column <= end.column) ||
      (position.lineNumber === start.lineNumber &&
        position.lineNumber < end.lineNumber &&
        position.column >= start.column) ||
      (position.lineNumber > start.lineNumber &&
        position.lineNumber === end.lineNumber &&
        position.column <= end.column);
    const distance =
      Math.abs(position.lineNumber - head.lineNumber) + Math.abs(position.column - head.column);
    if ((inside || distance <= 1) && (!best || distance < best.distance))
      best = { clientId, user: state.user, position: head, distance };
  }
  return best;
}

function cursorLabel(editor, doc, awareness, userId) {
  if (!awareness) return () => {};
  let node,
    active = null;
  const hide = () => {
    active = null;
    node?.remove();
    node = null;
  };
  const show = (match) => {
    active = match.position;
    const position = editor.getScrolledVisiblePosition(active);
    if (!position) {
      hide();
      return;
    }
    if (!node) {
      node = document.createElement("div");
      node.className = "cn-cursor-label";
      node.setAttribute("role", "tooltip");
      editor.getDomNode().appendChild(node);
    }
    node.textContent = match.user.name;
    node.style.setProperty("--cn-cursor-color", match.user.color);
    node.dataset.participant = match.user.id;
    node.dataset.placement = "above";
    node.style.left = `${position.left}px`;
    node.style.top = `${position.top}px`;
  };
  const move = (event) => {
    if (!event.target.position) {
      hide();
      return;
    }
    const match = participantAt(awareness, doc, userId, event.target.position);
    if (match) show(match);
    else hide();
  };
  const update = () => {
    if (!active) return;
    const match = participantAt(awareness, doc, userId, active);
    if (match) show(match);
    else hide();
  };
  const mouse = editor.onMouseMove(move),
    leave = editor.onMouseLeave(hide),
    scroll = editor.onDidScrollChange(update);
  awareness.on("update", update);
  return () => {
    mouse.dispose();
    leave.dispose();
    scroll.dispose();
    awareness.off("update", update);
    hide();
  };
}

export default function CodeEditor({
  doc,
  awareness,
  user,
  onCursor,
  height = "390px",
  readOnly = false,
  fontSize = 15,
  wordWrap = true,
  minimap = false,
  theme = "dark",
}) {
  const binding = useRef(),
    instance = useRef(),
    style = useRef(),
    label = useRef();
  useEffect(
    () => () => {
      binding.current?.destroy();
      label.current?.();
      awareness?.setLocalStateField("selection", null);
    },
    [doc, awareness],
  );
  useEffect(() => {
    instance.current?.updateOptions({
      readOnly,
      fontSize,
      lineHeight: Math.round(fontSize * 1.65),
      wordWrap: wordWrap ? "on" : "off",
      minimap: { enabled: minimap },
    });
  }, [readOnly, fontSize, wordWrap, minimap]);
  useEffect(() => {
    if (!awareness) return;
    const element = document.createElement("style");
    element.dataset.codenestCursors = "true";
    document.head.appendChild(element);
    style.current = element;
    const update = () => {
      element.textContent = remoteRules(awareness, user?.id);
    };
    awareness.on("update", update);
    update();
    return () => {
      awareness.off("update", update);
      element.remove();
    };
  }, [awareness, user?.id]);
  useEffect(() => {
    registerThemes();
    monaco.editor.setTheme(theme === "light" ? LIGHT_THEME : DARK_THEME);
  }, [theme]);
  return (
    <Editor
      height={height}
      theme={theme === "light" ? LIGHT_THEME : DARK_THEME}
      language="python"
      defaultValue={doc.getText("code").toString()}
      onMount={(editor) => {
        registerThemes();
        monaco.editor.setTheme(theme === "light" ? LIGHT_THEME : DARK_THEME);
        instance.current = editor;
        binding.current?.destroy();
        binding.current = new MonacoBinding(
          doc.getText("code"),
          editor.getModel(),
          new Set([editor]),
          awareness,
        );
        label.current = cursorLabel(editor, doc, awareness, user?.id);
        if (onCursor) editor.onDidChangeCursorPosition((event) => onCursor(event.position.lineNumber));
      }}
      options={{
        fontFamily: '"Cascadia Code","JetBrains Mono",Consolas,"Courier New",monospace',
        fontSize,
        lineHeight: Math.round(fontSize * 1.65),
        fontLigatures: true,
        padding: { top: 16 },
        readOnly,
        minimap: { enabled: minimap },
        scrollBeyondLastLine: false,
        automaticLayout: true,
        tabSize: 4,
        insertSpaces: true,
        wordWrap: wordWrap ? "on" : "off",
        accessibilitySupport: "on",
        ariaLabel: "Shared Python code",
        renderLineHighlight: "gutter",
        renderWhitespace: "selection",
        bracketPairColorization: { enabled: true, independentColorPoolPerBracketType: true },
        guides: { indentation: true, highlightActiveIndentation: true },
        smoothScrolling: true,
        stickyScroll: { enabled: false },
        scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
        cursorBlinking: "smooth",
        occurrencesHighlight: "singleFile",
        quickSuggestions: { other: true, comments: false, strings: false },
        suggestOnTriggerCharacters: true,
      }}
    />
  );
}
