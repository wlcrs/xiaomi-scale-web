import { defineConfig } from "vite";
import { sveltekit } from "@sveltejs/kit/vite";
import adapter from "@sveltejs/adapter-static";

const base = process.env.BASE_PATH || "";
if (base && (!base.startsWith("/") || base.endsWith("/"))) throw new Error("BASE_PATH must start with / and have no trailing slash.");
const basePath: "" | `/${string}` = base ? `/${base.slice(1)}` : "";

export default defineConfig({
  plugins: [sveltekit({
    adapter: adapter(),
    paths: { base: basePath }
  })]
});
