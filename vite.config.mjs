import { defineConfig } from "vite";

// lib/ is built by tsc (keeps floppy-filter a real dependency); Vite builds only the browser bundle.
export default defineConfig({
    build: {
        lib: {
            entry: "src/index.ts",
            name: "SimpleAccess", // window.SimpleAccess
            formats: ["umd"],
            fileName: () => "simple-access.min.js",
        },
        outDir: "dist",
        emptyOutDir: true,
        target: "es2017",
        sourcemap: false,
    },
});
