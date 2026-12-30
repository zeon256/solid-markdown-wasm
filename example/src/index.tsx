/* @refresh reload */
import { render } from "@solidjs/web";

import "./index.css";
import App from "./App";

const root = document.getElementById("root");

if (!root) {
  throw new Error("index.html has no #root element to render into.");
}

render(() => <App />, root);
