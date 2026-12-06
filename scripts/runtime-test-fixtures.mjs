import assert from "node:assert/strict";
import fs from "node:fs";
import { Script } from "node:vm";
import ts from "typescript";
import { getCaptureWhisperOverride } from "../src/core/domain/captureSession.ts";

export function readSource(file) {
  return fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
}

export function runClassicScript(file, globals) {
  return new Script(readSource(file), { filename: file }).runInNewContext(globals);
}

export function loadTypeScript(file, imports, globals = {}) {
  const { outputText } = ts.transpileModule(readSource(file), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  new Script(outputText, { filename: file }).runInNewContext({
    exports,
    require(id) {
      assert(Object.hasOwn(imports, id), `Missing test dependency ${id} for ${file}`);
      return imports[id];
    },
    ...globals,
  });
  return exports;
}

export function installBackground(overrides) {
  let receive;
  const origin = "chrome-extension://jotdown-test/";
  const captureGlobals = { URL, JotDownLiveCapture: { getCaptureWhisperOverride } };
  runClassicScript("public/background/caption-utils.js", captureGlobals);
  runClassicScript("public/background.js", {
    importScripts() {},
    extractMeetRoomCodeFromUrl: captureGlobals.extractMeetRoomCodeFromUrl,
    getCaptureWhisperOverride,
    chrome: {
      runtime: {
        getURL: (path) => origin + path,
        onInstalled: { addListener() {} },
        onMessage: {
          addListener(listener) {
            receive = listener;
          },
        },
      },
      tabs: { onUpdated: { addListener() {} }, onRemoved: { addListener() {} } },
    },
    enqueueDbWrite: (task) => Promise.resolve().then(task),
    ...overrides,
  });
  assert.equal(typeof receive, "function");
  return {
    dispatch: receive,
    popup: { url: `${origin}popup.html` },
    async request(message, sender = { tab: { id: 7 } }) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`No reply for ${message.action}`)), 500);
        receive(message, sender, (response) => {
          clearTimeout(timer);
          resolve(structuredClone(response));
        });
      });
    },
  };
}

export function installInferenceWorker(file, pipeline, imports = {}, globals = {}) {
  let onMessage;
  const messages = [];
  const self = {
    location: { origin: "https://jotdown.test" },
    navigator: { gpu: { requestAdapter: async () => ({}) } },
    addEventListener: (event, handler) => {
      assert.equal(event, "message");
      onMessage = handler;
    },
    postMessage: (message) => messages.push(structuredClone(message)),
  };
  const env = {};
  loadTypeScript(
    file,
    {
      "@huggingface/transformers": { env, pipeline },
      "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url": { default: "/runtime.wasm" },
      ...imports,
    },
    { self, URL, ...globals },
  );
  return {
    env,
    async request(data) {
      messages.length = 0;
      await (onMessage ?? self.onmessage)({ data });
      return messages.at(-1);
    },
  };
}
