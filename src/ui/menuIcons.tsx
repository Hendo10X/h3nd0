import type { JSX } from "solid-js";

// Line icons tinted with an accent colour, no background: the colour alone tells actions apart.
function Icon(props: { color: string; children: JSX.Element }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.3"
      stroke-linecap="round"
      stroke-linejoin="round"
      style={{ color: props.color }}
      aria-hidden="true"
    >
      {props.children}
    </svg>
  );
}

export const NewFileIcon = () => (
  <Icon color="var(--syntax-function)">
    <path d="M8.5 1.5h-5v13h9v-9M8.5 1.5l4 4h-4M10 10.5H6M8 8.5v4" />
  </Icon>
);

export const NewFolderIcon = () => (
  <Icon color="var(--syntax-number)">
    <path d="M1.5 3.5h4.5l1.5 1.5h7v8.5h-13zM10 9.5H6M8 7.5v4" />
  </Icon>
);

export const CutIcon = () => (
  <Icon color="var(--syntax-type)">
    <circle cx="4.5" cy="11.5" r="2" />
    <circle cx="11.5" cy="11.5" r="2" />
    <path d="M6 10l6-8.5M10 10L4 1.5" />
  </Icon>
);

export const PasteIcon = () => (
  <Icon color="var(--syntax-type)">
    <path d="M5.5 2.5h-2v12h9v-12h-2M5.5 1.5h5v2h-5z" />
  </Icon>
);

export const MoveIcon = () => (
  <Icon color="var(--syntax-keyword)">
    <path d="M1.5 3.5h4.5l1.5 1.5h7v8.5h-13zM5.5 9.5h5M8.5 7.5l2 2-2 2" />
  </Icon>
);

export const RenameIcon = () => (
  <Icon color="var(--syntax-property)">
    <path d="M10.5 2.5l3 3-8 8h-3v-3zM9 4l3 3" />
  </Icon>
);

export const CopyPathIcon = () => (
  <Icon color="var(--syntax-string)">
    <path d="M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3" />
  </Icon>
);

export const CollapseIcon = () => (
  <Icon color="var(--muted-foreground)">
    <path d="M4 6l4 4 4-4" />
  </Icon>
);

export const TrashIcon = () => (
  <Icon color="var(--destructive)">
    <path d="M2.5 4.5h11M6 4.5v-2h4v2M4 4.5l.8 9h6.4l.8-9" />
  </Icon>
);

export const PinIcon = () => (
  <Icon color="var(--syntax-number)">
    <path d="M9.5 2.5l4 4-2.5 1-2.5 2.5.5 3-1 1-6-6 1-1 3 .5L8.5 5zM5 11l-2.5 2.5" />
  </Icon>
);

export const CloseMenuIcon = () => (
  <Icon color="var(--muted-foreground)">
    <path d="M4 4l8 8M12 4l-8 8" />
  </Icon>
);
