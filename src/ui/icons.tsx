import { languageForPath } from "../editor/languages";
import "./icons.css";

export function FileIcon(props: { path: string }) {
  const language = () => languageForPath(props.path);
  return (
    <svg
      class="file-icon"
      style={{ color: language().id === "plain" ? "var(--muted-foreground)" : `var(${language().accentVar})` }}
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path d="M3.5 1.5h6l3 3v10h-9z" stroke="currentColor" stroke-linejoin="round" />
      <path d="M9.5 1.5v3h3" stroke="currentColor" stroke-linejoin="round" />
    </svg>
  );
}

export function FolderIcon(props: { open: boolean }) {
  return (
    <svg class="file-icon file-icon--folder" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      {props.open ? (
        <path d="M1.5 13.5v-10h4.5l1.5 1.5h6v2M1.5 13.5l2-6h11l-2 6z" stroke="currentColor" stroke-linejoin="round" />
      ) : (
        <path d="M1.5 3.5h4.5l1.5 1.5h7v8.5h-13z" stroke="currentColor" stroke-linejoin="round" />
      )}
    </svg>
  );
}
