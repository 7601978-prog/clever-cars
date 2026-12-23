import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve, dirname, join, relative, basename } from "node:path";
import babel from "@babel/core";
import presetEnv from "@babel/preset-env";
import postcss from "postcss";
import customProperties from "postcss-custom-properties";
import { parse } from "acorn";
import { buildSync } from "esbuild";

const require = createRequire(import.meta.url);
const root = resolve(process.argv[2] || "public");
const options = { sourceType: "script", presets: [[presetEnv, {
  targets: { chrome: "38", safari: "8" }, modules: false, bugfixes: true,
}]], comments: true };
function compile(code) {
  try { parse(code, { ecmaVersion: 5, allowHashBang: true }); return code; } catch {}
  const transformed = babel.transformSync(code, options).code;
  parse(transformed, { ecmaVersion: 5, allowHashBang: true });
  return transformed;
}
const scripts = new Set();
const styles = new Set();
function resource(htmlPath, src) {
  if (/^(?:https?:|\/\/|data:|blob:)/i.test(src)) return null;
  const pathname = src.split(/[?#]/)[0];
  const file = resolve(pathname.startsWith("/") ? root : dirname(htmlPath), pathname.replace(/^\/+/, ""));
  return file.startsWith(root + "/") && existsSync(file) ? file : null;
}
const dom = readFileSync(new URL("./legacy-dom.js", import.meta.url), "utf8");
const polyfill = [
  readFileSync(require.resolve("core-js-bundle/minified.js"), "utf8"),
  readFileSync(require.resolve("whatwg-fetch/dist/fetch.umd.js"), "utf8"), dom,
].join("\n;\n");
parse(polyfill, { ecmaVersion: 5 });
const polyfillLoader = 'if(!window.Promise||!window.fetch||!window.URLSearchParams||!window.Map||!window.Set||!window.Symbol||!Object.assign||!Object.entries||!Object.fromEntries||' +
  '!Array.from||!Array.prototype.includes||!Array.prototype.flat||!Array.prototype.flatMap||!String.prototype.padStart||!window.Element||!Element.prototype.closest||!Element.prototype.append||' +
  '!Element.prototype.replaceChildren||!window.KeyboardEvent||!("key" in KeyboardEvent.prototype)||!window.CSS||!CSS.supports||!CSS.supports("display","grid"))' +
  'document.write(\'<script src="/funtech-tv-polyfills.js"><\\/script>\');';
parse(polyfillLoader, { ecmaVersion: 5 });
const polyfillPath = join(root, "funtech-tv-polyfills.js");
writeFileSync(polyfillPath, polyfill);
let files = 0;
for (const entry of readdirSync(root, { withFileTypes: true })) {
  if (!entry.isFile() || !/\.html?$/i.test(entry.name)) continue;
  const file = join(root, entry.name);
  let html = readFileSync(file, "utf8");
  // The script must precede all scripts, including a classic inline bootloader.
  // Only old TV browsers get the polyfills: phones and computers must not download them.
  html = html.replace(/<head\b[^>]*>/i, head => head + "\n<script>" + polyfillLoader + "</script>");
  html = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (all, attrs, body) => {
    const src = attrs.match(/\bsrc\s*=\s*["']([^"']+)["']/i)?.[1];
    const module = /\btype\s*=\s*["']module["']/i.test(attrs);
    if (src) {
      const external = resource(file, src);
      if (!external) return all;
      if (module) {
        const bundle = buildSync({ entryPoints: [external], bundle: true, format: "iife", target: "es2015",
          platform: "browser", write: false, logLevel: "silent",
          define: { "import.meta.url": "document.currentScript.src" } }).outputFiles[0].text;
        const output = join(dirname(external), "funtech-legacy-" + basename(external).replace(/\.m?js$/, ".js"));
        writeFileSync(output, compile(bundle));
        const url = "/" + relative(root, output).replaceAll("\\", "/");
        return '<script defer src="' + url + '"></script>';
      }
      scripts.add(external);
      return all;
    }
    if (!body.trim() || /\btype\s*=/i.test(attrs)) return all;
    return "<script" + attrs + ">" + compile(body).replace(/<\/script/gi, "<\\/script") + "</script>";
  });
  const inlineStyles = [...html.matchAll(/<style(?:\s[^>]*)?>([\s\S]*?)<\/style>/gi)];
  for (const match of inlineStyles) {
    if (!match[1].includes("var(")) continue;
    const css = (await postcss([customProperties({ preserve: true })]).process(match[1], { from: file })).css;
    html = html.replace(match[0], "<style>" + css + "</style>");
  }
  for (const link of html.matchAll(/<link\b[^>]*href=["']([^"']+\.css(?:\?[^"']*)?)["'][^>]*>/gi)) {
    const css = resource(file, link[1]); if (css) styles.add(css);
  }
  writeFileSync(file, html);
  files++;
}
for (const path of scripts) {
  writeFileSync(path, compile(readFileSync(path, "utf8")));
}
for (const file of styles) {
  const input = readFileSync(file, "utf8");
  if (input.includes("var(")) writeFileSync(file, (await postcss([customProperties({ preserve: true })]).process(input, { from: file })).css);
}
if (!files) throw Error("No game HTML pages in " + root);
console.log("Legacy build: " + files + " HTML files, " + scripts.size + " classic scripts validated as ES5.");
