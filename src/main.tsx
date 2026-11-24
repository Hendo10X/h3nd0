import { render } from "solid-js/web";

// Fonts are bundled, not fetched from a CDN: a desktop app must work offline and start fast.
// Latin subsets only, to keep the installer small.
import "@fontsource/instrument-sans/latin-400.css";
import "@fontsource/instrument-sans/latin-600.css";
import "@fontsource/geist-mono/latin-400.css";
import "@fontsource/geist-mono/latin-500.css";

import "./styles/tokens.css";
import "./styles/global.css";
import { App } from "./App";

const root = document.getElementById("root");
if (!root) throw new Error("index.html is missing <div id=\"root\">");

render(() => <App />, root);
