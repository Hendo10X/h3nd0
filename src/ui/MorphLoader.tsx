import "./morphLoader.css";

// A square rounding into a circle and back as it turns, after the "Morph" loader idea on
// loading.dev, built from scratch in CSS (theirs is React-only). Colour comes from currentColor.
export function MorphLoader(props: { size?: number; label?: string }) {
  const size = () => `${props.size ?? 12}px`;
  return <span class="morph-loader" role="img" aria-label={props.label ?? "Working"} style={{ width: size(), height: size() }} />;
}
