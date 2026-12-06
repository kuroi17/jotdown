// Mode 2 (real Google Meet + real YouTube Taglish lecture tab):
//   npm run test:live
//   Optional flags:
//     --url="https://www.youtube.com/watch?v=..."   (YouTube lecture to present with audio)
//     --duration=90                                  (seconds to record before Save & Review)
//     --subject="Data Analysis"                      (subject label in JotDown popup)
// Uses persistent Chromium profile (.e2e-profile/) so Google sign-in persists across runs.

import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, "dist");
const PROFILE_DIR = path.join(ROOT, ".e2e-profile");

const args = process.argv.slice(2);
const isLiveMode = args.includes("--live");
const isTranscriptSplitMode = args.includes("--transcript-split");
const isCapturePauseMode = args.includes("--capture-pause");
const isLibraryMode = args.includes("--library");
const isHeadless = args.includes("--headless");
const argValue = (prefix, fallback) => {
  const hit = args.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
};

const YOUTUBE_URL = argValue(
  "--url=",
  "https://www.youtube.com/results?search_query=taglish+data+analysis+t-test+lecture+philippines",
);
const LIVE_DURATION_SEC = Math.max(15, Number(argValue("--duration=", "75")) || 75);
const SUBJECT_LABEL = argValue("--subject=", "Data Analysis");

function ensureDistBuilt() {
  if (!fs.existsSync(path.join(DIST_DIR, "manifest.json"))) {
    console.log("[Setup] dist/ not found — running npm run build once...");
    execSync("npm run build", { cwd: ROOT, stdio: "inherit" });
  }
}

function findChromiumExecutable() {
  try {
    const defaultExe = chromium.executablePath();
    if (defaultExe && fs.existsSync(defaultExe)) return defaultExe;
  } catch {
  }

  const cacheRoots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "ms-playwright"),
    path.join(os.homedir(), "AppData", "Local", "ms-playwright"),
    path.join(os.homedir(), "Library", "Caches", "ms-playwright"),
    path.join(os.homedir(), ".cache", "ms-playwright"),
  ].filter(Boolean);

  for (const msPlaywright of [...new Set(cacheRoots)]) {
    if (!fs.existsSync(msPlaywright)) continue;
    const dirs = fs
      .readdirSync(msPlaywright)
      .filter((d) => /^chromium-\d+$/.test(d))
      .sort()
      .reverse();
    for (const dir of dirs) {
      const candidates = [
        path.join(msPlaywright, dir, "chrome-win64", "chrome.exe"),
        path.join(msPlaywright, dir, "chrome-win", "chrome.exe"),
        path.join(msPlaywright, dir, "chrome-mac-arm64", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"),
        path.join(msPlaywright, dir, "chrome-mac-x64", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"),
        path.join(msPlaywright, dir, "chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium"),
        path.join(msPlaywright, dir, "chrome-linux64", "chrome"),
        path.join(msPlaywright, dir, "chrome-linux", "chrome"),
      ];
      for (const exe of candidates) {
        if (fs.existsSync(exe)) return exe;
      }
    }
  }
  return undefined;
}

function ensureChromiumExecutable() {
  const existing = findChromiumExecutable();
  if (existing) return existing;

  console.log("[Setup] Playwright Chromium not found — downloading once (~150MB)...");
  execSync("npx playwright-core install chromium", { cwd: ROOT, stdio: "inherit" });
  const installed = findChromiumExecutable();
  assert(installed, "Failed to install Playwright Chromium. Run: npx playwright-core install chromium");
  return installed;
}

function buildSimulatedMeetHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Meet - jot-test-sim</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: system-ui, sans-serif; }
    body { background: #202124; color: #fff; height: 100vh; display: flex; flex-direction: column; overflow: hidden; }
    .stage { flex: 1; display: flex; gap: 16px; padding: 18px 20px 10px; align-items: center; }
    .pres-wrap { flex: 1.7; background: #111; border-radius: 10px; overflow: hidden; height: 68vh; display: flex; align-items: center; justify-content: center; }
    .pres-wrap video { width: 100%; height: 100%; object-fit: contain; }
    .grid { flex: 1; display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; height: 68vh; }
    .tile { background: #3c4043; border-radius: 10px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; }
    .tile img { width: 56px; height: 56px; border-radius: 50%; object-fit: cover; }
    .tile span { font-size: 12px; color: #e8eaed; }
    .captions-bar { min-height: 92px; padding: 8px 24px; background: rgba(0,0,0,0.55); display: flex; flex-direction: column; gap: 6px; }
    .nMcdL { display: flex; align-items: flex-start; gap: 10px; }
    .nMcdL img { width: 26px; height: 26px; border-radius: 50%; }
    .NWpY1d { font-size: 12px; font-weight: 700; color: #aecbfa; }
    .ygicle { font-size: 14px; color: #fff; }
    .toolbar { height: 64px; display: flex; align-items: center; justify-content: center; gap: 14px; background: #202124; border-top: 1px solid #3c4043; }
    .toolbar button { padding: 10px 16px; border-radius: 999px; border: 0; background: #3c4043; color: #fff; font-weight: 600; cursor: pointer; }
    .toolbar button[aria-pressed="true"] { background: #8ab4f8; color: #202124; }
  </style>
</head>
<body>
  <div class="stage">
    <div class="pres-wrap" data-is-presentation="true" aria-label="Jhudilyn Mae Macalalad presentation">
      <video id="pres-video" autoplay muted playsinline></video>
    </div>
    <div class="grid">
      <div class="tile" data-self-name="Jhudilyn Mae Macalalad" aria-label="Jhudilyn Mae Macalalad">
        <img alt="Jhudilyn Mae Macalalad" src="https://lh3.googleusercontent.com/a/default-user=s96-c" />
        <span>Jhudilyn Mae Macalalad</span>
      </div>
      <div class="tile" data-self-name="Aaron Rovic De Castro" aria-label="Aaron Rovic De Castro">
        <img alt="Aaron Rovic De Castro" src="https://lh3.googleusercontent.com/a/default-user=s96-c" />
        <span>Aaron Rovic De Castro</span>
      </div>
    </div>
  </div>

  <div id="captions-region" role="region" aria-label="Captions" class="captions-bar" style="display:none;opacity:0.8;pointer-events:auto">
    <div><div role="listbox" aria-label="Caption language"><div role="option">English (Australia)</div></div></div>
  </div>

  <div class="toolbar" id="meet-toolbar" role="region" aria-label="Call controls">
    <div class="gPfPb" jsname="TUXR0d" style="position:fixed; bottom:72px; left:50%; transform:translateX(-50%);">
      <div class="LuoWzc"></div>
    </div>
    <button aria-label="Caption settings" data-tooltip="Caption settings">Settings</button>
    <button id="cc-btn" aria-label="Captions and translation" role="button" aria-haspopup="dialog" aria-pressed="false" aria-expanded="false"><i class="google-symbols" aria-hidden="true">translate_cc</i></button>
    <button id="leave-call-btn" aria-label="Leave call"><span class="google-material-icons">call_end</span></button>
  </div>

  <div id="call-ended-screen" style="display:none; flex:1; align-items:center; justify-content:center; flex-direction:column; gap:16px;">
    <h1>You left the meeting</h1>
    <div style="display:flex; gap:12px;">
      <button type="button">Rejoin</button>
      <button type="button">Return to home screen</button>
    </div>
  </div>

  <canvas id="slide-canvas" width="960" height="540" style="display:none"></canvas>

  <script>
    const canvas = document.getElementById("slide-canvas");
    const ctx = canvas.getContext("2d");
    const video = document.getElementById("pres-video");
    const ccBtn = document.getElementById("cc-btn");
    const capRegion = document.getElementById("captions-region");

    function drawSlide(title, bullets, redInk) {
      // Same beige template as real Data Analysis class!
      ctx.fillStyle = "#e6ddd2";
      ctx.fillRect(0, 0, 960, 540);
      ctx.fillStyle = "#4b382a";
      ctx.font = "bold 46px Georgia, serif";
      ctx.fillText(title, 64, 110);
      ctx.font = "28px Georgia, serif";
      bullets.forEach((b, i) => {
        ctx.fillText(b, 72, 195 + i * 56);
      });
      if (redInk) {
        ctx.strokeStyle = "#dc2626";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(72, 206);
        ctx.lineTo(290, 206);
        ctx.stroke();
      }
    }

    const SLIDES = [
      { title: "Learning Outcomes", bullets: ["1. Explain inferential statistics", "2. Differentiate test types", "3. Identify statistical tools", "4. Apply appropriate tests", "5. Interpret results"] },
      { title: "Why use Parametric Test?", bullets: ["• Require data to follow a normal distribution.", "• Applied to interval or ratio data.", "• Considered more powerful than non-parametric tests."] },
      { title: "T-Test Overview", bullets: ["A t-test is a statistical tool used to compare means.", "It determines whether a difference between groups", "is statistically significant for quantitative data."] },
      { title: "Problem Statement", bullets: ["Male students: 2, 5, 2, 3, 5, 7, 2, 4, 3, 1", "Female students: 6, 9, 8, 7, 9, 6, 8, 9, 10, 8", "Two-tailed hypothesis test at 0.05 significance."] },
    ];

    drawSlide(SLIDES[0].title, SLIDES[0].bullets, false);
    const stream = canvas.captureStream(15);
    video.srcObject = stream;
    video.play().catch(() => {});

    window.__simState = { ccEnabled: false, slideIdx: 0 };

    // Exact 2026 Google Meet 2-step UI (live-verified on meet.google.com):
    // - Clicking "Captions and translation" (#cc-btn) asynchronously (~25ms) replaces .LuoWzc inside .gPfPb
    //   and mounts <button jsname="RrG0hf" aria-label="Turn on captions">
    // - Clicking button[jsname="RrG0hf"] turns captions ON, switches label to "Turn off live captions",
    //   and keeps the sub-bar open until #cc-btn is clicked again to close it!
    const gPfPb = document.querySelector(".gPfPb");
    const leaveCallBtn = document.getElementById("leave-call-btn");

    function renderSubBar(open) {
      const nextLuo = document.createElement("div");
      nextLuo.className = "LuoWzc";
      if (open) {
        const isOn = window.__simState.ccEnabled;
        nextLuo.innerHTML =
          '<div class="AU8rGd WYbxac" style="display:flex;gap:10px;padding:8px 14px;background:#292a2d;border-radius:24px;">' +
            '<button id="cc-turn-on-btn" jsname="RrG0hf" aria-label="' + (isOn ? "Turn off live captions" : "Turn on captions") + '" style="display:inline-flex;align-items:center;gap:6px;padding:6px 14px;border-radius:20px;border:0;background:#3c4043;color:#fff;cursor:pointer;">' +
              '<i class="google-symbols" aria-hidden="true">' + (isOn ? "check" : "closed_caption_off") + '</i>' +
              '<span jsname="V67aGc" aria-hidden="true">' + (isOn ? "Live captions" : "Turn on captions") + '</span>' +
            '</button>' +
            '<button jsname="YpX94b" aria-label="Turn on speech translation" style="padding:6px 14px;border-radius:20px;border:0;background:#3c4043;color:#fff;">Translate speech</button>' +
          '</div>';
      }
      gPfPb.innerHTML = "";
      gPfPb.appendChild(nextLuo);
      gPfPb.setAttribute("role", open ? "dialog" : "");
      const turnOnBtn = nextLuo.querySelector('button[jsname="RrG0hf"]');
      if (turnOnBtn) {
        turnOnBtn.addEventListener("click", () => {
          const next = !window.__simState.ccEnabled;
          window.__simState.ccEnabled = next;
          ccBtn.setAttribute("aria-pressed", String(next));
          capRegion.style.display = next ? "flex" : "none";
          turnOnBtn.setAttribute("aria-label", next ? "Turn off live captions" : "Turn on captions");
          const lblSpan = turnOnBtn.querySelector('span[jsname="V67aGc"]');
          if (lblSpan) lblSpan.textContent = next ? "Live captions" : "Turn on captions";
        });
      }
    }

    ccBtn.addEventListener("click", () => {
      const open = ccBtn.getAttribute("aria-expanded") !== "true";
      setTimeout(() => {
        ccBtn.setAttribute("aria-expanded", String(open));
        renderSubBar(open);
      }, 25);
    });

    leaveCallBtn.addEventListener("click", () => {
      document.querySelector(".stage").style.display = "none";
      document.getElementById("meet-toolbar").style.display = "none";
      gPfPb.innerHTML = "";
      capRegion.style.display = "none";
      document.getElementById("call-ended-screen").style.display = "flex";
      // Mimic Google Meet SPA navigation from /room-code -> /home after leaving call
      setTimeout(() => {
        try {
          window.history.pushState({}, "", "/home");
        } catch {}
      }, 250);
    });

    window.__setSimSlide = (idx, redInk = false) => {
      const s = SLIDES[idx];
      if (!s) return;
      window.__simState.slideIdx = idx;
      drawSlide(s.title, s.bullets, redInk);
    };

    window.__pushCaption = (speaker, text) => {
      if (!window.__simState.ccEnabled) return;
      const block = document.createElement("div");
      block.className = "nMcdL";
      block.innerHTML =
        '<img alt="' + speaker + '" src="https://lh3.googleusercontent.com/a/default-user=s96-c" />' +
        '<div><div class="NWpY1d">' + speaker + '</div><div class="ygicle">' + text + "</div></div>";
      capRegion.appendChild(block);
      while (capRegion.children.length > 4) capRegion.removeChild(capRegion.firstChild);
    };
  </script>
</body>
</html>`;
}

async function getExtensionId(context) {
  let [sw] = context.serviceWorkers();
  if (!sw) {
    sw = await context.waitForEvent("serviceworker", { timeout: 15000 });
  }
  const match = sw.url().match(/^chrome-extension:\/\/([a-z]{32})\//);
  assert(match, `Could not resolve extension ID from ${sw.url()}`);
  return match[1];
}

const onboardingPrivacyCopy = [
  "JotDown takes care of your lecture notes and slides.",
  "No microphone or camera recordings.",
  "Your lecture audio is processed privately on your device.",
];
const permissionNotice = "“I’m capturing captions and shared slides with JotDown for personal study.”";

async function deleteConfirmation(page, title) {
  const dialog = page.getByRole("dialog", { name: title, exact: true });
  await dialog.waitFor();
  const mascot = dialog.locator('.jot-mascot[data-mood="delete"] [data-bubble]');
  assert.match(await mascot.getAttribute("src"), /\/07_Delete\.bubble\.webp$/);
  return dialog;
}

async function successToast(page, message) {
  const toast = page.locator(".toast-success").filter({ has: page.getByText(message, { exact: true }) });
  await toast.waitFor();
  const mascot = toast.locator('.jot-mascot[data-mood="success"] [data-bubble]');
  assert.match(await mascot.getAttribute("src"), /\/05_Success\.bubble\.webp$/);
  assert(await toast.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    const viewport = element.ownerDocument.defaultView;
    const { clientWidth, clientHeight } = element.ownerDocument.documentElement;
    const inset = viewport.innerWidth <= 640 ? 12 : 24;
    return Math.abs(clientWidth - bounds.right - inset) <= 2 &&
      Math.abs(clientHeight - bounds.bottom - inset) <= 2;
  }));
  return toast;
}

async function assertBackBesidePrimary(actions, primaryLabel) {
  const back = actions.getByRole("button", { name: "Back", exact: true });
  const primary = actions.getByRole("button", { name: primaryLabel, exact: true });
  const [backBounds, primaryBounds] = await Promise.all([back.boundingBox(), primary.boundingBox()]);
  assert(backBounds && primaryBounds, `Back and ${primaryLabel} should be visible in the footer`);
  assert(backBounds.x + backBounds.width < primaryBounds.x, `Back should be to the left of ${primaryLabel}`);
  assert(Math.abs(backBounds.y - primaryBounds.y) <= 1, `Back and ${primaryLabel} should share a row`);
}

async function startFromMeetPrompt(meetPage, subject, duplicateTitle) {
  const prompt = meetPage.locator("#jotdown-meet-prompt");
  const actions = prompt.locator(".meet-prompt-actions");
  const back = actions.getByRole("button", { name: "Back", exact: true });
  await prompt.getByRole("button", { name: "Set Up Capture" }).click();
  await prompt.getByRole("heading", { name: "Your lecture, on your device." }).waitFor();
  assert(await prompt.getByRole("button", { name: "Close popup" }).isVisible());
  await assertBackBesidePrimary(actions, "Review Permission");
  await back.click();
  await prompt.getByRole("button", { name: "Set Up Capture" }).click();
  for (const text of onboardingPrivacyCopy) await prompt.getByText(text, { exact: true }).waitFor();
  assert.equal(await prompt.getByText("Meet captions are hidden during capture.", { exact: true }).count(), 0);
  await prompt.getByRole("button", { name: "Review Permission" }).click();
  await assertBackBesidePrimary(actions, "Start Capture");
  await back.click();
  await prompt.getByRole("heading", { name: "Your lecture, on your device." }).waitFor();
  await prompt.getByRole("button", { name: "Review Permission" }).click();

  const start = prompt.getByRole("button", { name: "Start Capture" });
  await start.waitFor();
  await prompt.getByText(permissionNotice, { exact: true }).waitFor();
  assert(await start.isDisabled(), "Meet capture should require instructor consent");
  const input = prompt.locator("#prompt-subject-input");
  assert.equal(await input.inputValue(), "", "A new session should not reuse a stored subject");
  assert.equal(await input.getAttribute("placeholder"), "Enter lecture title…");
  assert.equal(await input.evaluate((element) => getComputedStyle(element, "::placeholder").fontWeight), "400");
  assert.equal(await input.evaluate((element) => getComputedStyle(element).caretColor), "rgba(0, 0, 0, 0)");
  const remove = prompt.getByRole("button", { name: "Delete lecture title" });
  const save = prompt.getByRole("button", { name: "Save", exact: true });
  const cancel = prompt.getByRole("button", { name: "Cancel", exact: true });
  const draftTitle = subject || "Temporary Meet title";
  assert(await remove.isHidden());
  await input.click();
  assert(await input.isEditable());
  assert.deepEqual(await prompt.locator(".meet-prompt-subject-actions").getByRole("button").allTextContents(), ["Cancel", "Save"]);
  assert.notEqual(await input.evaluate((element) => getComputedStyle(element).caretColor), "rgba(0, 0, 0, 0)");
  await input.fill(draftTitle);
  assert.equal(await input.evaluate((element) => getComputedStyle(element).fontWeight), "700");
  await save.click();
  await remove.waitFor();
  assert.equal(await meetPage.locator(".toast-success").count(), 0);
  assert.equal(await prompt.locator(".meet-prompt-field").getByRole("button").count(), 1);
  assert.equal(await input.inputValue(), draftTitle);
  assert.equal(await input.getAttribute("readonly"), "");
  assert(await start.isDisabled(), "Entering a subject should not substitute for consent");
  const consent = prompt.getByRole("checkbox");
  await input.click();
  assert(await remove.isHidden());
  await input.fill("Unsaved subject");
  await consent.check();
  assert(await start.isDisabled(), "Leaving the subject input should not save the draft");
  await cancel.click();
  await remove.waitFor();
  assert.equal(await input.inputValue(), draftTitle);
  await remove.click();
  const titleDelete = await deleteConfirmation(meetPage, "Delete this lecture title?");
  await titleDelete.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.equal(await input.inputValue(), draftTitle);
  await remove.click();
  await titleDelete.getByRole("button", { name: "Delete", exact: true }).click();
  await remove.waitFor({ state: "hidden" });
  assert.equal(await input.inputValue(), "");
  assert.equal(await meetPage.locator(".toast-success").count(), 0);
  assert(await consent.isChecked(), "Clearing the Meet title should preserve consent");
  assert(await start.isEnabled(), "Subject is optional once the instructor has consented");
  if (duplicateTitle) {
    await input.click();
    await input.fill(duplicateTitle);
    await save.click();
    const conflict = meetPage.getByRole("dialog", { name: "This title is already in use", exact: true });
    assert(await conflict.evaluate((element) => element.matches("dialog.feedback-dialog:modal")));
    await conflict.getByRole("button", { name: "Rename", exact: true }).click();
    assert.equal(await input.inputValue(), duplicateTitle);
    await cancel.click();
    assert.equal(await input.inputValue(), "");
  }
  if (subject) {
    await input.press("Enter");
    await input.fill(subject);
    await input.press("Enter");
    await remove.waitFor();
    assert.equal(await input.inputValue(), subject);
    assert.equal(await input.getAttribute("readonly"), "");
    assert(!(await input.evaluate((element) => element.matches(":focus-visible"))));
  }
  await consent.uncheck();
  assert(await start.isDisabled());
  await consent.check();
  await start.click();
}

async function startTimedCaptionCapture(context, meetPage, extId, lectureTitle) {
  const [worker] = context.serviceWorkers();
  await worker.evaluate(() => chrome.storage.local.set({ whisperMode: "off" }));
  const dashboard = await context.newPage();
  await dashboard.goto(`chrome-extension://${extId}/index.html`);
  await meetPage.bringToFront();
  await meetPage.locator("#pres-video").evaluate((video) => video.remove());
  const prompt = meetPage.locator("#jotdown-meet-prompt");
  await prompt.getByRole("button", { name: "Set Up Capture" }).click();
  await prompt.getByRole("button", { name: "Review Permission" }).click();
  const title = prompt.locator("#prompt-subject-input");
  await title.click();
  await title.fill(lectureTitle);
  await prompt.getByRole("button", { name: "Save", exact: true }).click();
  await prompt.getByRole("checkbox").check();
  await prompt.getByRole("button", { name: "Start Capture" }).click();
  await meetPage.waitForFunction(() => window.__simState.ccEnabled);
  // Keep one discussion slide so advancing the clock cannot trigger a presentation transition.
  assert(await worker.evaluate(async () => {
    for (let attempt = 0; attempt < 40; attempt++) {
      const { activeLectureId, activeSlideId } = await chrome.storage.local.get(["activeLectureId", "activeSlideId"]);
      const lecture = activeLectureId && await JotDownDB.getLecture(activeLectureId);
      const slide = lecture?.slides.find(({ id }) => id === activeSlideId);
      if (slide?.imageDataUrl) return true;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    return false;
  }), "The discussion slide must be captured before testing caption timing");
  // The detector takes its own initial frame after the immediate capture.
  await meetPage.waitForTimeout(2200);

  const toolbar = meetPage.locator("#jotdown-pill");
  await toolbar.getByRole("button", { name: "Live Preview" }).click();
  const preview = meetPage.getByRole("region", { name: "Live Preview" });
  const previewTranscript = preview.locator(".transcript-list");
  await previewTranscript.waitFor();
  await worker.evaluate(async () => {
    const { capturingTabId, startTime } = await chrome.storage.local.get(["capturingTabId", "startTime"]);
    await chrome.scripting.executeScript({
      target: { tabId: capturingTabId },
      args: [startTime],
      func: (start) => {
        const now = Date.now.bind(Date);
        Date.now = () => document.documentElement.dataset.captionTestTime === undefined
          ? now()
          : start + Number(document.documentElement.dataset.captionTestTime);
      },
    });
  });

  return { worker, dashboard, toolbar, preview, previewTranscript };
}

async function runTranscriptSplitScenario(context, meetPage, extId) {
  const lectureTitle = "Timed transcript regression";
  const { worker, dashboard, toolbar, preview, previewTranscript } =
    await startTimedCaptionCapture(context, meetPage, extId, lectureTitle);
  const speaker = "Test Instructor";
  const before = "This paragraph begins at 04:58. These additional words arrive before the quick note.";
  const afterNote = " These words arrive after the quick note and before the bookmark.";
  const afterBookmark = " The remainder arrives after both saved moments.";
  const note = "Review the point made here.";
  const bookmark = "Return to this example.";
  const setCaption = (time, text) => meetPage.evaluate(({ time, text, speaker }) => {
    document.documentElement.dataset.captionTestTime = String(time);
    const caption = document.querySelector("#captions-region .ygicle");
    if (caption) caption.textContent = text;
    else window.__pushCaption(speaker, text);
  }, { time, text, speaker });
  const saveAnnotation = async (time, type, text) => {
    await meetPage.evaluate((value) => { document.documentElement.dataset.captionTestTime = String(value); }, time);
    await toolbar.getByRole("button", { name: type === "Note" ? "Notes" : "Bookmark", exact: true }).click();
    const editor = meetPage.locator("#jotdown-recording-entry-popup");
    const timestamp = `05:${String(Math.floor(time / 1000) - 300).padStart(2, "0")}`;
    assert.match(await editor.locator(".recording-entry-meta").textContent(), new RegExp(`${timestamp}$`));
    await editor.getByRole("textbox", { name: type === "Note" ? "Quick note" : "Bookmark note" }).fill(text);
    await editor.getByRole("button", { name: `Save ${type}`, exact: true }).click();
    await editor.waitFor({ state: "hidden" });
    return timestamp;
  };
  const contents = (transcript) => transcript.locator("[data-transcript-text], .annotation-previews li").evaluateAll((entries) =>
    entries.map((entry) => entry.matches("[data-transcript-text]")
      ? { text: entry.textContent }
      : { text: entry.querySelector("p").textContent, time: entry.querySelector("time").textContent }));

  await setCaption(298000, "This paragraph begins at 04:58.");
  await previewTranscript.getByText("This paragraph begins at 04:58.", { exact: true }).waitFor({ timeout: 7000 }).catch(async (error) => {
    console.error("Preview contents:", await preview.textContent());
    console.error("Caption DOM:", await meetPage.locator("#captions-region").textContent());
    console.error("Captured slides:", await worker.evaluate(async () => {
      const { activeLectureId } = await chrome.storage.local.get("activeLectureId");
      const lecture = await JotDownDB.getLecture(activeLectureId);
      return lecture.slides.map(({ id, time, transcript }) => ({ id, time, transcript }));
    }));
    throw error;
  });
  await setCaption(304000, before);
  await previewTranscript.getByText(before, { exact: true }).waitFor();
  assert.deepEqual(await contents(previewTranscript), [{ text: before }]);
  assert.equal(await previewTranscript.locator(".lp-seg-time").textContent(), "04:58");
  assert.equal(await previewTranscript.locator(".lp-speaker").textContent(), speaker);

  const noteTime = await saveAnnotation(305000, "Note", note);
  await setCaption(306000, before + afterNote);
  await previewTranscript.getByText(afterNote.trim(), { exact: true }).waitFor();
  assert.deepEqual(await contents(previewTranscript), [{ text: before }, { text: note, time: noteTime }, { text: afterNote }]);
  const bookmarkTime = await saveAnnotation(308000, "Bookmark", bookmark);
  await setCaption(309000, before + afterNote + afterBookmark);
  await previewTranscript.getByText(afterBookmark.trim(), { exact: true }).waitFor();
  const live = await contents(previewTranscript);
  assert.deepEqual(live, [
    { text: before },
    { text: note, time: "05:05" },
    { text: afterNote },
    { text: bookmark, time: bookmarkTime },
    { text: afterBookmark },
  ]);

  await toolbar.getByRole("button", { name: "End Capture", exact: true }).click();
  await meetPage.getByRole("dialog", { name: "End this capture?" }).getByRole("button", { name: "Save & Review" }).click();
  await dashboard.getByRole("dialog", { name: "Lecture saved!" }).getByRole("button", { name: "Done" }).click();
  await dashboard.getByRole("tab", { name: "Raw Transcript" }).click();
  const review = dashboard.locator(".transcript-list");
  await review.getByText(afterBookmark.trim(), { exact: true }).waitFor();
  assert.deepEqual(await contents(review), live);
  assert.equal(await review.locator(".transcript-body-line time").textContent(), "04:58");
  assert.equal(await review.locator(".speaker-name").textContent(), speaker);
  console.log("PASS: Live Preview and Dashboard split the 04:58 caption at the 05:05 Quick Note and the 05:08 Bookmark.");

  const capture = await worker.evaluate(async () => {
    const { lastCompletedLectureId } = await chrome.storage.local.get("lastCompletedLectureId");
    const lecture = await JotDownDB.getLecture(lastCompletedLectureId);
    const [slide] = lecture.slides;
    const [caption] = slide.transcript;
    const times = caption.captionEvents.map(({ elapsedMs }) => elapsedMs);
    const paragraphs = slide.transcript.length;
    const later = "The instructor then introduced a separate example.";
    // Simulate an older transcript with paragraph timestamps and no caption events.
    delete caption.captionEvents;
    slide.transcript.push({ id: "legacy-next-caption", time: "05:12", speaker: caption.speaker, text: later });
    await JotDownDB.putLecture(lecture);
    return { times, text: caption.text, paragraphs, later };
  });
  assert.deepEqual(capture, {
    times: [298000, 304000, 306000, 309000],
    text: before + afterNote + afterBookmark,
    paragraphs: 1,
    later: "The instructor then introduced a separate example.",
  });
  await dashboard.reload();
  await dashboard.locator(".unorganized-main").getByText(lectureTitle, { exact: true }).click();
  await dashboard.getByRole("tab", { name: "Raw Transcript" }).click();
  await review.getByText(capture.later, { exact: true }).waitFor();
  assert.deepEqual(await contents(review), [
    { text: capture.text },
    { text: note, time: "05:05" },
    { text: bookmark, time: "05:08" },
    { text: capture.later },
  ]);
  assert.equal(await review.getByText("Saved annotations without caption timing", { exact: true }).count(), 0);
  console.log("PASS: Legacy annotations follow their paragraph and keep their timestamps.");
}

async function runCapturePauseScenario(context, meetPage, extId) {
  const { worker, dashboard, toolbar, previewTranscript } =
    await startTimedCaptionCapture(context, meetPage, extId, "Pause boundary regression");
  assert.deepEqual(await worker.evaluate(async () => {
    await ensureOffscreenDocument();
    const ready = await sendOffscreenMessage({ action: "OFFSCREEN_AUDIO_READY" }, 10);
    await stopOffscreenDocument();
    return ready;
  }), { ok: true }, "The real offscreen recorder must initialize with the APIs Chrome exposes there.");
  const capture = await worker.evaluate(async () => {
    const { activeLectureId, activeSlideId, captureEpoch } =
      await chrome.storage.local.get(["activeLectureId", "activeSlideId", "captureEpoch"]);
    return { lectureId: activeLectureId, slideId: activeSlideId, captureEpoch };
  });

  // Run the production audio pipeline with a local signal in place of Chrome's tab permission prompt.
  const audio = await context.newPage();
  await audio.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext();
      const output = context.createMediaStreamDestination();
      window.testTone = context.createOscillator();
      window.testTone.frequency.value = 440;
      window.testTone.connect(output);
      window.testTone.start();
      await context.resume();
      return output.stream;
    };
    window.MediaRecorder = class extends MediaRecorder {
      constructor(...args) {
        super(...args);
        window.testRecorder = this;
      }
    };
  });
  await audio.goto(`chrome-extension://${extId}/offscreen.html`);
  assert.equal(await worker.evaluate(async (capture) => (await chrome.runtime.sendMessage({
    action: "OFFSCREEN_START_CAPTURE", streamId: "test-tone", whisperMode: "post",
    activeSlideId: capture.slideId, ...capture,
  }))?.ok, capture), true);
  await meetPage.bringToFront();

  const early = "These captions belong to the first two recorded minutes.";
  const pending = "This final sentence arrived just before Pause.";
  const pausedFirst = "Paused material on the cumulative caption must stay out.";
  const pausedLast = "More paused material ends with a distinctive rolling anchor.";
  const resumed = "These are the first new words after Resume.";
  const rolled = "The remounted caption continues with fresh content.";
  const final = "This final passage completes the second recorded period.";
  const update = (time, text, { remount = false, pause = false } = {}) =>
    meetPage.evaluate(({ time, text, remount, pause }) => {
      document.documentElement.dataset.captionTestTime = String(time);
      const caption = document.querySelector("#captions-region .ygicle");
      if (!caption) window.__pushCaption("Test Instructor", text);
      else {
        caption.textContent = text;
        if (remount) {
          const row = caption.closest(".nMcdL");
          row.replaceWith(row.cloneNode(true));
        }
      }
      if (pause) document.querySelector("#jotdown-overlay-root").shadowRoot.getElementById("btn-pause-toggle").click();
    }, { time, text, remount, pause });
  const state = () => worker.evaluate(() => chrome.storage.local.get(["isPaused", "wordCount", "capturePausedMs", "captureEpoch"]));
  const lines = (transcript) => transcript.locator("[data-transcript-text]").allTextContents();

  await update(1000, early);
  await previewTranscript.getByText(early, { exact: true }).waitFor();
  // Keep enough real samples of the first tone while the lecture clock is fixed.
  await audio.waitForTimeout(750);
  await update(120000, `${early} ${pending}`, { pause: true });
  const resume = toolbar.getByRole("button", { name: "Resume", exact: true });
  await resume.waitFor();
  await audio.waitForFunction(() => window.testRecorder?.state === "paused");
  await audio.evaluate(() => { window.testTone.frequency.value = 880; });
  await previewTranscript.getByText(`${early} ${pending}`, { exact: true }).waitFor();
  const paused = await state();
  assert.equal(paused.isPaused, true);
  assert.equal(await toolbar.locator("#jotdown-timer").textContent(), "02:00");

  await update(300000, `${early} ${pending} ${pausedFirst}`);
  await update(720000, `${pausedFirst} ${pausedLast}`, { remount: true });
  await meetPage.evaluate(() => window.__pushCaption("Another instructor", "This entire speaker turn happened during the pause."));
  await meetPage.waitForTimeout(750);
  assert.equal((await state()).wordCount, paused.wordCount);
  assert.deepEqual(await lines(previewTranscript), [`${early} ${pending}`]);
  const sendLateWhisper = () => audio.evaluate((capture) => chrome.runtime.sendMessage({
    action: "APPLY_SLIDE_WHISPER_TRANSCRIPT", ...capture, text: "This delayed verification text was not recorded in the active session.",
  }), capture);
  const sendLateCaption = () => worker.evaluate(async (capture) => {
    const { capturingTabId } = await chrome.storage.local.get("capturingTabId");
    const [response] = await chrome.scripting.executeScript({
      target: { tabId: capturingTabId },
      args: [capture],
      func: (capture) => chrome.runtime.sendMessage({
        action: "CAPTURE_CAPTION", ...capture,
        segment: { id: "stale-caption", time: "02:00", speaker: "Test Instructor", text: "A stale caption was delivered after the pause." },
      }),
    });
    return response.result;
  }, capture);
  assert.equal((await sendLateWhisper()).status, "inactive-capture-result");
  assert.equal((await sendLateCaption()).status, "ignored");

  await audio.evaluate(() => { window.testTone.frequency.value = 660; });
  await resume.click();
  await toolbar.getByRole("button", { name: "Pause", exact: true }).waitFor();
  await audio.waitForFunction(() => window.testRecorder?.state === "recording");
  assert.equal((await state()).capturePausedMs, 600000);
  assert.equal((await sendLateWhisper()).status, "inactive-capture-result");
  assert.equal((await sendLateCaption()).status, "ignored");
  await update(721000, `${pausedFirst} ${pausedLast} ${resumed}`);
  await previewTranscript.getByText(resumed, { exact: true }).waitFor();
  await update(735000, `a distinctive rolling anchor. ${resumed} ${rolled}`, { remount: true });
  await previewTranscript.getByText(`${resumed} ${rolled}`, { exact: true }).waitFor();
  await update(840000, `a distinctive rolling anchor. ${resumed} ${rolled} ${final}`);
  const newTurn = "A different instructor returns with a fresh example.";
  await meetPage.evaluate((text) => {
    document.querySelector("#captions-region .nMcdL:last-child .ygicle").textContent = text;
  }, newTurn);
  const expected = [`${early} ${pending}`, `${resumed} ${rolled} ${final}`, newTurn];
  await previewTranscript.getByText(expected[1], { exact: true }).waitFor();
  await previewTranscript.getByText(newTurn, { exact: true }).waitFor();
  assert.deepEqual(await lines(previewTranscript), expected);
  assert.deepEqual(await previewTranscript.locator(".lp-seg-time").allTextContents(), ["00:01", "02:01", "04:00"]);

  await audio.evaluate(() => {
    const recorder = window.testRecorder;
    const stop = recorder.stop.bind(recorder);
    recorder.stop = () => {
      const save = recorder.onstop;
      recorder.onstop = event => setTimeout(() => save.call(recorder, event), 1800);
      stop();
    };
  });
  const nextSlideId = capture.slideId + "-audio-test";
  assert.equal(await worker.evaluate(async slideId =>
    (await chrome.runtime.sendMessage({ action: "OFFSCREEN_UPDATE_SLIDE", slideId })).status,
    nextSlideId), "updated");
  assert.equal(await audio.evaluate(() => window.testRecorder.state), "recording");
  await audio.waitForTimeout(250);
  await worker.evaluate(() => chrome.runtime.sendMessage({ action: "OFFSCREEN_STOP" }));
  const proof = await audio.evaluate(async (slideId) => {
    const record = await new Promise((resolve, reject) => {
      const request = indexedDB.open("jotdown-db", 2);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const get = request.result.transaction("slideAudio").objectStore("slideAudio").get(slideId);
        get.onsuccess = () => resolve(get.result);
        get.onerror = () => reject(get.error);
      };
    });
    const context = new AudioContext();
    const decoded = await context.decodeAudioData(await new Blob(record.chunks, { type: record.mimeType }).arrayBuffer());
    const samples = decoded.getChannelData(0);
    const levels = [440, 880, 660].map((frequency) => {
      let sine = 0;
      let cosine = 0;
      for (let i = 0; i < samples.length; i++) {
        const phase = 2 * Math.PI * frequency * i / decoded.sampleRate;
        sine += samples[i] * Math.sin(phase);
        cosine += samples[i] * Math.cos(phase);
      }
      return Math.hypot(sine, cosine) / samples.length;
    });
    await context.close();
    return { levels, duration: record.durationSec };
  }, capture.slideId);
  const [beforeTone, pausedTone, resumedTone] = proof.levels;
  assert(beforeTone > 0.01 && resumedTone > 0.01 && pausedTone < Math.min(beforeTone, resumedTone) / 10,
    `Recording must contain the two active tones and exclude the paused tone: ${JSON.stringify(proof)}`);

  await toolbar.getByRole("button", { name: "End Capture", exact: true }).click();
  await meetPage.getByRole("dialog", { name: "End this capture?" }).getByRole("button", { name: "Save & Review" }).click();
  await dashboard.getByRole("dialog", { name: "Lecture saved!" }).getByRole("button", { name: "Done" }).click();
  await dashboard.getByRole("tab", { name: "Raw Transcript" }).click();
  const review = dashboard.locator(".transcript-list");
  await review.getByText(expected[1], { exact: true }).waitFor();
  assert.deepEqual(await lines(review), expected);
  const saved = await worker.evaluate(async (id) => JotDownDB.getLecture(id), capture.lectureId);
  assert.equal(saved.duration, "04:00");
  assert.deepEqual(saved.slides.flatMap((slide) => slide.transcript.map(({ text }) => text)), expected);
  console.log("PASS: Live Preview and Dashboard omit the simulated 10-minute pause, retain both active periods, and reject stale Whisper results.");
  console.log("PASS: The recorded audio contains both active tones and excludes the tone played while paused.");

  const discardUrl = "https://meet.google.com/jot-test-discard";
  await context.route(discardUrl, (route) => route.fulfill({
    status: 200, contentType: "text/html; charset=utf-8", body: buildSimulatedMeetHtml(),
  }));
  const discardPage = await context.newPage();
  await discardPage.goto(discardUrl);
  const discardCapture = await startTimedCaptionCapture(context, discardPage, extId, "Discard regression");
  const { activeLectureId: discardedId } = await worker.evaluate(() => chrome.storage.local.get("activeLectureId"));
  assert(discardedId);
  await discardCapture.toolbar.getByRole("button", { name: "Bookmark", exact: true }).click();
  const bookmarkDialog = discardPage.getByRole("dialog", { name: "Bookmark moment" });
  await bookmarkDialog.getByRole("textbox", { name: "Bookmark note" }).fill("This bookmark should be discarded.");
  await bookmarkDialog.getByRole("button", { name: "Save Bookmark" }).click();
  await bookmarkDialog.waitFor({ state: "hidden" });
  assert.equal((await worker.evaluate((id) => JotDownDB.getLectureBookmarks(id), discardedId)).length, 1);

  await discardCapture.toolbar.getByRole("button", { name: "End Capture", exact: true }).click();
  await discardPage.getByRole("dialog", { name: "End this capture?" }).getByRole("button", { name: "Discard Capture" }).click();
  await discardPage.getByRole("dialog", { name: "Discard this lecture?" }).getByRole("button", { name: "Discard Lecture" }).click();
  await discardCapture.toolbar.waitFor({ state: "detached" });
  const discarded = await worker.evaluate(async (id) => ({
    lecture: await JotDownDB.getLecture(id),
    bookmarks: await JotDownDB.getLectureBookmarks(id),
    state: await chrome.storage.local.get(["isCapturing", "lastDiscardedLectureId", "lastCompletedLectureId"]),
  }), discardedId);
  assert.equal(discarded.lecture, undefined);
  assert.deepEqual(discarded.bookmarks, []);
  assert.deepEqual(discarded.state, {
    isCapturing: false, lastDiscardedLectureId: discardedId, lastCompletedLectureId: capture.lectureId,
  });
  console.log("PASS: Discard removes the active lecture and its bookmarks while preserving the previous saved lecture.");
}

async function runLibraryScenario(context, extId) {
  const worker = context.serviceWorkers()[0];
  const slideId = "library-e2e-slide";
  const audioBytes = [23, 27, 47, 51];
  const lecture = {
    id: "library-e2e", subjectId: "", folderId: null, title: "Library test lecture",
    instructor: "", date: "2026-12-05", duration: "00:30", slideCount: 1,
    slides: [{ id: slideId, number: 1, title: "Test slide", time: "00:00", points: [], transcript: [] }],
  };
  await worker.evaluate(async ({ record, slideId, audioBytes }) => {
    await JotDownDB.putLecture(record);
    await JotDownDB.saveSlideAudioBlob(slideId, record.id, new Blob([new Uint8Array(audioBytes)]), "audio/webm", 3);
  }, { record: lecture, slideId, audioBytes });
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extId}/index.html`);
  await page.getByRole("tab", { name: /Folders/ }).click();
  await page.getByRole("button", { name: /New Folder/ }).click();
  await page.getByRole("textbox", { name: /Folder Name/ }).fill("Test Folder");
  await page.getByRole("button", { name: "Create Folder", exact: true }).click();
  await page.getByRole("button", { name: "Open Test Folder folder" }).click();
  await page.getByRole("button", { name: "Add Lectures", exact: true }).click();
  await page.getByRole("checkbox", { name: `Select ${lecture.title}` }).check();
  await page.getByRole("button", { name: "Move to Folder", exact: true }).click();
  await page.getByRole("button", { name: new RegExp(lecture.title) }).waitFor();
  const readLecture = () => worker.evaluate((id) => JotDownDB.getLecture(id), lecture.id);
  const folderId = (await readLecture()).folderId;
  assert.ok(folderId);

  await page.reload();
  await page.getByRole("tab", { name: /Folders/ }).click();
  await page.getByRole("button", { name: "Folder actions" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("dialog", { name: "Delete this folder?" }).getByRole("button", { name: "Delete", exact: true }).click();
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  await undo.waitFor();
  assert.equal((await readLecture()).folderId, null);
  await undo.click();
  await page.getByRole("button", { name: "Open Test Folder folder" }).waitFor();
  assert.equal((await readLecture()).folderId, folderId);

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Google Meet captions" }).click();
  const capturePreferences = page.getByRole("dialog", { name: "Capture preferences" });
  const whisperBackup = capturePreferences.getByRole("switch", { name: "Whisper Audio Backup" });
  await whisperBackup.waitFor();
  assert.equal(await whisperBackup.getAttribute("aria-checked"), "true");
  await whisperBackup.click();
  await page.waitForFunction(async () => (await chrome.storage.local.get("whisperMode")).whisperMode === "off");
  await whisperBackup.click();
  await page.waitForFunction(async () => (await chrome.storage.local.get("whisperMode")).whisperMode === "auto");
  await capturePreferences.getByRole("button", { name: "Done", exact: true }).click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Create Backup" }).click();
  const download = await downloadPromise;
  const backup = JSON.parse(fs.readFileSync(await download.path(), "utf8"));
  assert.equal(backup.lectures.find(({ id }) => id === lecture.id).folderId, folderId);
  backup.lectures = [{ ...lecture, title: "Restored lecture", folderId: "missing" }];
  await page.locator('input[type="file"][accept=".json,application/json"]').setInputFiles({
    name: "jotdown-backup.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)),
  });
  await page.getByRole("dialog", { name: "Replace local data with this backup?" })
    .getByRole("button", { name: "Restore backup", exact: true }).click();
  await page.getByText("Backup restored to IndexedDB successfully.", { exact: true }).waitFor();
  assert.equal((await readLecture()).title, "Restored lecture");
  assert.equal((await readLecture()).folderId, null);
  console.log("PASS: Folder creation, move, delete, Undo, and backup restore persist through the dashboard.");

  await verifyRecordingDeletion({ worker, page, lecture, slideId, audioBytes, undo });
}

async function verifyRecordingDeletion({ worker, page, lecture, slideId, audioBytes, undo }) {
  async function readAudio(id) {
    return page.evaluate((key) => new Promise((resolve, reject) => {
      const open = indexedDB.open("jotdown-db", 2);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const read = db.transaction("slideAudio").objectStore("slideAudio").get(key);
        read.onerror = () => { db.close(); reject(read.error); };
        read.onsuccess = () => {
          db.close();
          const audio = read.result;
          if (!audio) return resolve(null);
          new Blob(audio.chunks).arrayBuffer().then((buffer) => resolve([...new Uint8Array(buffer)]), reject);
        };
      };
    }), id);
  }
  const confirmDelete = () => page.getByRole("dialog", { name: "Delete this recording?" })
    .getByRole("button", { name: "Delete", exact: true }).click();
  const openLibrary = () => page.getByRole("button", { name: "My Library", exact: true }).click();
  const openSettings = () => page.getByRole("button", { name: "Settings", exact: true }).click();
  const openClearAll = () => page.getByRole("button", { name: "Clear all local data" }).click();
  const recording = page.getByRole("button", { name: /Restored lecture/ });
  const waitForAudioRemoval = (slideId) => page.waitForFunction((id) => new Promise((resolve, reject) => {
    const open = indexedDB.open("jotdown-db", 2);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const read = db.transaction("slideAudio").objectStore("slideAudio").getKey(id);
      read.onerror = () => { db.close(); reject(read.error); };
      read.onsuccess = () => { db.close(); resolve(read.result === undefined); };
    };
  }), slideId);

  await openLibrary();
  await page.getByRole("tab", { name: /Recordings/ }).click();
  await page.locator("article").filter({ has: recording }).getByRole("button", { name: "Actions", exact: true }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await confirmDelete();
  await undo.waitFor();
  await recording.waitFor({ state: "detached" });
  assert.deepEqual(await readAudio(slideId), audioBytes);
  await undo.click();
  await recording.waitFor();
  assert.deepEqual(await readAudio(slideId), audioBytes);

  await openSettings();
  await openClearAll();
  await page.getByRole("button", { name: "Choose recordings", exact: true }).click();
  const selection = page.getByRole("dialog", { name: "Choose recordings to delete" });
  await selection.getByRole("checkbox", { name: /Restored lecture/ }).check();
  await selection.getByRole("button", { name: "Delete selected (1)", exact: true }).click();
  await confirmDelete();
  await undo.waitFor();
  assert.deepEqual(await readAudio(slideId), audioBytes);
  await undo.click();
  await openLibrary();
  await recording.waitFor();
  assert.deepEqual(await readAudio(slideId), audioBytes);

  await openSettings();
  await openClearAll();
  await confirmDelete();
  await undo.waitFor();
  assert.deepEqual(await readAudio(slideId), audioBytes);
  await page.getByRole("button", { name: "Dismiss notification" }).click();
  await waitForAudioRemoval(slideId);
  await worker.evaluate(({ slideId, lectureId }) =>
    JotDownDB.saveSlideAudioBlob(slideId, lectureId, new Blob(["late audio"]), "audio/webm", 3),
  { slideId, lectureId: lecture.id });
  assert.equal(await readAudio(slideId), null);

  const interruptedSlideId = "interrupted-slide";
  await worker.evaluate(async ({ record, slideId }) => {
    const lectureId = "interrupted-lecture";
    await JotDownDB.putLecture({
      ...record,
      id: lectureId,
      slides: [{ ...record.slides[0], id: slideId }],
      deleted: true,
      pendingAudioDeletion: { id: "interrupted-deletion", purgeAfter: Date.now() - 1 },
    });
    await JotDownDB.saveSlideAudioBlob(slideId, lectureId, new Blob(["retained audio"]), "audio/webm", 3);
  }, { record: lecture, slideId: interruptedSlideId });
  assert.ok(await readAudio(interruptedSlideId));
  await page.reload();
  await waitForAudioRemoval(interruptedSlideId);
  console.log("PASS: Delete and Undo preserve the saved audio in both Library and Settings, and dismissal purges it.");
  console.log("PASS: A new dashboard finishes an interrupted audio deletion after the recovery deadline.");
}

async function runSimulatedE2E() {
  console.log("\n=== JotDown Automated E2E Workflow (Simulated Real-Meet Chromium) ===\n");
  ensureDistBuilt();

  const executablePath = ensureChromiumExecutable();
  const tempProfile = fs.mkdtempSync(path.join(os.tmpdir(), "jotdown-e2e-"));
  const consoleErrors = [];
  const profileDir = path.join(tempProfile, "Default");
  fs.mkdirSync(profileDir);
  fs.writeFileSync(path.join(profileDir, "Preferences"), JSON.stringify({
    settings: { a11y: { caretbrowsing: { enabled: true } } },
  }));

  const context = await chromium.launchPersistentContext(tempProfile, {
    headless: isHeadless || isTranscriptSplitMode || isCapturePauseMode || isLibraryMode,
    executablePath,
    viewport: { width: 1280, height: 800 },
    args: [
      `--disable-extensions-except=${DIST_DIR}`,
      `--load-extension=${DIST_DIR}`,
      "--use-fake-ui-for-media-stream",
      "--autoplay-policy=no-user-gesture-required",
    ],
  });

  try {
    const extId = await getExtensionId(context);
    console.log(`[1/6] Extension loaded in Chromium (id=${extId})`);

    if (isLibraryMode) {
      await runLibraryScenario(context, extId);
      return;
    }

    const meetPage = context.pages()[0] || (await context.newPage());
    meetPage.on("pageerror", (err) => consoleErrors.push(String(err)));
    meetPage.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await context.route("https://meet.google.com/jot-test-sim", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: buildSimulatedMeetHtml(),
      });
    });

    await meetPage.goto("https://meet.google.com/jot-test-sim", { waitUntil: "domcontentloaded" });
    if (isTranscriptSplitMode) {
      await runTranscriptSplitScenario(context, meetPage, extId);
      return;
    }
    if (isCapturePauseMode) {
      await runCapturePauseScenario(context, meetPage, extId);
      return;
    }
    await meetPage.waitForTimeout(1800);
    console.log("[2/6] Opened simulated Google Meet lecture tab (4-slide beige deck + Material icon CC off)");

    await meetPage.locator("#jotdown-meet-prompt").waitFor({ timeout: 6000 });
    const promptTitle = await meetPage.locator("#jotdown-meet-prompt .meet-prompt-title").textContent();
    assert(promptTitle?.includes("Capture this lecture with JotDown"), `Unexpected prompt title: ${promptTitle}`);
    assert.equal(await meetPage.evaluate(() => window.__simState.ccEnabled), false, "Leave Meet captions alone before consent");

    // Disable Whisper so the simulation can run without downloading the model.
    const prepPage = await context.newPage();
    await prepPage.goto(`chrome-extension://${extId}/index.html`, { waitUntil: "domcontentloaded" });
    await prepPage.evaluate(async () => {
      await chrome.storage.local.set({ subject: "hello", whisperMode: "off" });
    });
    await prepPage.close();

    for (const step of ["onboarding", "permission"]) {
      const dismissPage = await context.newPage();
      await dismissPage.goto(meetPage.url(), { waitUntil: "domcontentloaded" });
      const prompt = dismissPage.locator("#jotdown-meet-prompt");
      await prompt.getByRole("button", { name: "Set Up Capture" }).click();
      if (step === "permission") await prompt.getByRole("button", { name: "Review Permission" }).click();
      await prompt.getByRole("button", { name: "Close popup" }).click();
      assert(await prompt.isHidden(), `Close should dismiss the Meet ${step} screen`);
      assert.equal(await dismissPage.evaluate(() => window.__simState.ccEnabled), false);
      await dismissPage.close();
    }

    const setupPopup = await context.newPage();
    await meetPage.bringToFront();
    await setupPopup.goto(`chrome-extension://${extId}/popup.html`, { waitUntil: "domcontentloaded" });
    await setupPopup.getByRole("heading", { name: "Your lecture, on your device." }).waitFor();
    for (const text of onboardingPrivacyCopy) await setupPopup.getByText(text, { exact: true }).waitFor();
    assert(await setupPopup.getByRole("button", { name: "Close popup" }).isVisible());
    assert.equal(await setupPopup.getByText("Meet captions are hidden during capture.", { exact: true }).count(), 0);
    const onboarding = setupPopup.getByRole("region", { name: "Your lecture, on your device." });
    const dashboardBounds = await onboarding.getByRole("button", { name: "Dashboard", exact: true }).boundingBox();
    const onboardingContinue = onboarding.getByRole("button", { name: "Continue", exact: true });
    const continueBounds = await onboardingContinue.boundingBox();
    assert(dashboardBounds && continueBounds && dashboardBounds.x + dashboardBounds.width < continueBounds.x);
    assert(Math.abs(dashboardBounds.y - continueBounds.y) <= 1);
    await onboardingContinue.click();
    const captureSetup = setupPopup.getByRole("region", { name: "Lecture capture" });
    const whisperSwitch = captureSetup.getByRole("switch", { name: "Whisper Audio Backup" });
    await whisperSwitch.waitFor();
    assert.equal(await whisperSwitch.getAttribute("aria-checked"), "false", "The popup must reflect the saved Whisper preference");
    const setupActions = captureSetup.locator(".setup-actions");
    await assertBackBesidePrimary(setupActions, "Review Permission");
    await setupActions.getByRole("button", { name: "Back", exact: true }).click();
    await onboardingContinue.click();
    const readyBanner = captureSetup.getByRole("status").filter({ hasText: "Ready to capture" });
    assert.equal(await readyBanner.textContent(), "Ready to capture");
    const meetingAddress = captureSetup.locator(".tab-details p");
    assert.equal(await meetingAddress.textContent(), meetPage.url());
    assert.equal(await meetingAddress.getAttribute("title"), meetPage.url());
    const reviewPermission = captureSetup.getByRole("button", { name: "Review Permission" });
    const permission = setupPopup.getByRole("region", { name: "Confirm capture permission" });
    const permissionHeading = permission.getByRole("heading", { name: "Confirm capture permission" });
    const popupStart = permission.getByRole("button", { name: "Start Capture" });
    await reviewPermission.click();
    await permissionHeading.waitFor();
    assert.equal(await permission.locator(".capture-subject").count(), 0);
    assert(await popupStart.isDisabled());
    const permissionActions = permission.locator(".setup-actions");
    await assertBackBesidePrimary(permissionActions, "Start Capture");
    const backToCaptureSetup = permissionActions.getByRole("button", { name: "Back", exact: true });
    await backToCaptureSetup.click();
    const titlePlaceholder = captureSetup.getByText("Enter lecture title…", { exact: true });
    assert.equal(await titlePlaceholder.evaluate((element) => getComputedStyle(element).fontWeight), "400");
    const deletePopupSubject = captureSetup.getByRole("button", { name: "Delete lecture title" });
    assert(await deletePopupSubject.isHidden());
    await titlePlaceholder.click();
    const popupSubject = captureSetup.getByPlaceholder("Enter lecture title…");
    assert.deepEqual(await captureSetup.locator(".capture-subject-actions").getByRole("button").allTextContents(), ["Cancel", "Save"]);
    assert.equal(await popupSubject.inputValue(), "");
    assert.equal(await popupSubject.evaluate((element) => getComputedStyle(element, "::placeholder").fontWeight), "400");
    await popupSubject.fill("Explicit popup title");
    assert.equal(await popupSubject.evaluate((element) => getComputedStyle(element).fontWeight), "700");
    assert(await titlePlaceholder.isHidden());
    assert(await reviewPermission.isDisabled());
    await captureSetup.getByRole("button", { name: "Save", exact: true }).click();
    const savedTitle = captureSetup.locator("strong.capture-subject-name").filter({ hasText: /^Explicit popup title$/ });
    await deletePopupSubject.waitFor();
    assert.equal(await setupPopup.locator(".toast-success").count(), 0);
    assert.equal(await captureSetup.locator(".capture-subject-actions").getByRole("button").count(), 1);
    await savedTitle.click();
    await popupSubject.fill("Unsaved popup title");
    await captureSetup.getByRole("button", { name: "Cancel", exact: true }).click();
    await savedTitle.waitFor();
    await deletePopupSubject.click();
    const popupTitleDelete = await deleteConfirmation(setupPopup, "Delete this lecture title?");
    await popupTitleDelete.getByRole("button", { name: "Cancel", exact: true }).click();
    await savedTitle.waitFor();
    await deletePopupSubject.click();
    await popupTitleDelete.getByRole("button", { name: "Delete", exact: true }).click();
    await titlePlaceholder.waitFor();
    assert.equal(await setupPopup.locator(".toast-success").count(), 0);
    assert(await deletePopupSubject.isHidden());
    await captureSetup.getByRole("button", { name: /^Edit lecture title/ }).press("Enter");
    await popupSubject.fill("Explicit popup title");
    await popupSubject.press("Enter");
    await savedTitle.waitFor();
    assert(!(await captureSetup.getByRole("button", { name: /^Edit lecture title/ }).evaluate(async (element) => {
      await new Promise(requestAnimationFrame);
      return element.matches(":focus-visible");
    })));
    await reviewPermission.click();
    await permissionHeading.waitFor();
    assert.equal(await permission.getByText("Explicit popup title", { exact: true }).count(), 0);
    assert.equal(await permission.getByText("Review this one-session permission for", { exact: true }).count(), 0);
    assert.equal(await permission.getByRole("textbox").count(), 0);
    await permission.getByText(permissionNotice, { exact: true }).waitFor();
    assert(await popupStart.isDisabled());
    const popupConsent = permission.getByRole("checkbox");
    await popupConsent.check();
    assert(await popupStart.isEnabled());
    await popupConsent.uncheck();
    assert(await popupStart.isDisabled());
    await backToCaptureSetup.click();
    await savedTitle.waitFor();

    await setupPopup.evaluate(() => {
      const sendMessage = chrome.runtime.sendMessage.bind(chrome.runtime);
      chrome.runtime.sendMessage = (message, ...args) => {
        if (message.action !== "START_CAPTURE_FROM_POPUP") return sendMessage(message, ...args);
        window.jotdownStartRequest = message;
        return new Promise((resolve) => { window.jotdownFinishStart = resolve; });
      };
      window.close = () => { document.body.dataset.popupClosed = "true"; };
    });
    await reviewPermission.click();
    await popupConsent.check();
    await popupStart.click();
    await setupPopup.waitForFunction(() => Boolean(window.jotdownFinishStart));
    assert(await popupStart.isDisabled());
    assert.equal(await setupPopup.locator("body").getAttribute("data-popup-closed"), null);
    assert.deepEqual(await setupPopup.evaluate(() => window.jotdownStartRequest), {
      action: "START_CAPTURE_FROM_POPUP",
      tabId: await setupPopup.evaluate(async (url) => {
        const [tab] = await chrome.tabs.query({ url });
        return tab.id;
      }, meetPage.url()),
      subject: "Explicit popup title",
      confirmedTitle: undefined,
      captureWhisperMode: null,
      permissionConfirmed: true,
    });
    await setupPopup.evaluate(() => window.jotdownFinishStart({ status: "started" }));
    await setupPopup.locator('body[data-popup-closed="true"]').waitFor();
    console.log("      PASS: The toolbar popup waits for Chrome to confirm Start Capture before closing.");
    await setupPopup.close();
    await meetPage.bringToFront();
    await meetPage.reload({ waitUntil: "domcontentloaded" });

    await startFromMeetPrompt(meetPage, SUBJECT_LABEL);

    await meetPage.locator("#jotdown-pill").waitFor({ timeout: 8000 });
    assert.equal(await meetPage.locator("#modal-slot > *").count(), 0);
    assert.equal(await meetPage.locator("#jotdown-meet-prompt").count(), 0, "Meet prompt should auto-hide once capture starts");
    console.log("[3/6] Completed the three-step Meet prompt and started capture");

    const initialPopup = await context.newPage();
    await initialPopup.goto(`chrome-extension://${extId}/popup.html`, { waitUntil: "domcontentloaded" });
    await initialPopup.getByRole("heading", { name: "Capturing your lecture…" }).waitFor({ timeout: 5000 });
    assert.equal(await initialPopup.locator(".jot-mascot").getAttribute("data-mood"), "listening");
    await initialPopup.locator(".recording-status .tab-details p").filter({ hasText: meetPage.url() }).waitFor({ timeout: 5000 });
    await initialPopup.close();
    await meetPage.bringToFront();
    console.log("      PASS: The recording popup opens directly with Jot listening.");

    await meetPage.waitForFunction(() => {
      const captionRegion = document.getElementById("captions-region");
      return window.__simState?.ccEnabled === true &&
        document.getElementById("cc-btn")?.getAttribute("aria-expanded") === "false" &&
        getComputedStyle(captionRegion).opacity === "0" &&
        getComputedStyle(captionRegion).display !== "none";
    }, undefined, { timeout: 6000 });
    console.log("      PASS: Meet captions enabled after consent and were visually hidden with their DOM available.");

    const dashPage = await context.newPage();
    await dashPage.goto(`chrome-extension://${extId}/index.html`, { waitUntil: "domcontentloaded" });
    await dashPage.waitForTimeout(800);
    await meetPage.bringToFront();

    // The language selector was present before any speech. Add one inside a speech block too.
    await meetPage.waitForTimeout(900);
    await meetPage.evaluate(() => {
      window.__pushCaption(
        "Jhudilyn Mae Macalalad",
        "At the end of this lesson, students are expected to explain inferential statistics and differentiate test types.",
      );
      const selector = document.createElement("button");
      selector.setAttribute("role", "combobox");
      selector.textContent = " English (Australia)";
      document.querySelector("#captions-region .ygicle").appendChild(selector);
    });
    await meetPage.waitForTimeout(1600);

    const toolbar = meetPage.locator("#jotdown-pill");
    const previewButton = toolbar.getByRole("button", { name: "Live Preview" });
    const preview = meetPage.getByRole("region", { name: "Live Preview", includeHidden: true });
    const toolbarBounds = await toolbar.boundingBox();
    assert.equal(await previewButton.getAttribute("aria-expanded"), "false");
    assert.deepEqual(
      await toolbar.locator(".btn-group button").evaluateAll((buttons) => buttons.map((button) => button.id)),
      ["btn-live-preview", "btn-quick-note", "btn-bookmark", "btn-captions-toggle", "btn-pause-toggle", "btn-stop"],
    );
    const captionsToggle = toolbar.getByRole("button", { name: "Show Meet Captions" });
    assert.equal(await captionsToggle.getAttribute("aria-pressed"), "false");
    await captionsToggle.click();
    assert.equal(await meetPage.locator("#captions-region").evaluate((el) => getComputedStyle(el).opacity), "0.8");
    const hideCaptionsToggle = toolbar.getByRole("button", { name: "Hide Meet Captions" });
    assert.equal(await hideCaptionsToggle.getAttribute("aria-pressed"), "true");
    await hideCaptionsToggle.click();
    assert.equal(await meetPage.locator("#captions-region").evaluate((el) => getComputedStyle(el).opacity), "0");
    await previewButton.hover();
    assert(await toolbar.locator(".toolbar-tooltip").filter({ hasText: /^Live Preview$/ }).isVisible(), "Preview tooltip should appear on hover");
    await previewButton.click();
    await preview.getByRole("heading", { name: "Slide 1 of 1" }).waitFor();
    await preview.getByText("explain inferential statistics", { exact: false }).waitFor();
    const lectureNotes = preview.locator(".lp-transcript");
    assert.doesNotMatch(await lectureNotes.textContent(), /English \(Australia\)/,
      "The Meet language selector must not appear in Live Preview");
    await lectureNotes.click();
    assert.deepEqual(await lectureNotes.evaluate((element) => ({
      editable: element.isContentEditable,
      caret: getComputedStyle(element).caretColor,
    })), { editable: false, caret: "rgba(0, 0, 0, 0)" });

    // The same words still belong in the transcript when they are spoken.
    const spokenExample = "English (Australia) is the example, so jump to bottom of the page.";
    await meetPage.evaluate((text) => window.__pushCaption("Jhudilyn Mae Macalalad", text), spokenExample);
    await preview.getByText(spokenExample, { exact: false }).waitFor();
    console.log("      PASS: Lecture Notes exclude the Meet language selector and keep the same words in speech.");
    await preview.getByRole("img", { name: "Captured slide" }).evaluate((image) => image.decode());
    const panelBounds = await preview.boundingBox();
    const viewportWidth = meetPage.viewportSize().width;
    assert(panelBounds && panelBounds.width < viewportWidth / 2, "Live Preview should be a narrow side panel");
    assert.equal(panelBounds.width, 326);
    assert.equal(panelBounds.height, 480);
    assert(viewportWidth - (panelBounds.x + panelBounds.width) <= 16, "Live Preview should sit along the right edge");
    assert.deepEqual(await toolbar.boundingBox(), toolbarBounds, "Opening the side panel should keep the toolbar in place");
    await toolbar.getByRole("button", { name: "Pause", exact: true }).click();
    assert(await toolbar.getByRole("button", { name: "Bookmark" }).isDisabled());
    await toolbar.getByRole("button", { name: "Resume", exact: true }).click();

    const toolbarNotes = toolbar.getByRole("button", { name: "Notes", exact: true });
    const bookmarkButton = toolbar.getByRole("button", { name: "Bookmark", exact: true });
    const entryPopup = toolbar.locator("#jotdown-recording-entry-popup");
    const entryMeta = entryPopup.locator(".recording-entry-meta");
    const quickNotes = entryPopup.getByRole("textbox", { name: "Quick note" });
    const noteField = entryPopup.getByRole("textbox", { name: "Bookmark note" });
    const cancelEntry = entryPopup.locator('[data-entry-page="editor"]').getByRole("button", { name: "Cancel" });
    const viewSaved = (count) => entryPopup.getByRole("button", { name: `View Saved (${count})`, exact: true });
    const savedList = entryPopup.locator(".recording-entry-list");
    const savedDetails = entryPopup.locator(".recording-entry-text");
    const savedEntry = (text) => savedList.getByRole("button").filter({ hasText: text });
    const saveEntry = async (kind, text, editing = false) => {
      await (kind === "Note" ? quickNotes : noteField).fill(text);
      await entryPopup.getByRole("button", { name: `Save ${kind}`, exact: true }).click();
      if (editing) await savedDetails.filter({ hasText: text }).waitFor();
      else await entryPopup.waitFor({ state: "hidden" });
      await successToast(meetPage, `${kind === "Note" ? "Quick Note" : "Bookmark"} saved!`);
    };
    const confirmEntryDeletion = async (text, kind, count) => {
      await savedEntry(text).click();
      const deleteEntry = entryPopup.getByRole("button", { name: "Delete", exact: true });
      await deleteEntry.click();
      const confirmation = await deleteConfirmation(meetPage, `Delete this ${kind}?`);
      const bounds = await confirmation.boundingBox();
      const viewport = meetPage.viewportSize();
      assert(bounds && Math.abs(bounds.x + bounds.width / 2 - viewport.width / 2) <= 2);
      assert(Math.abs(bounds.y + bounds.height / 2 - viewport.height / 2) <= 2);
      await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
      assert.equal(await savedDetails.textContent(), text);
      await deleteEntry.click();
      await confirmation.getByRole("button", { name: "Delete", exact: true }).click();
      await viewSaved(count).waitFor();
      await successToast(meetPage, `${kind[0].toUpperCase()}${kind.slice(1)} deleted`);
      assert(await savedList.isVisible());
      assert(await savedEntry(text).isHidden());
    };
    assert(await entryPopup.isHidden());
    for (const label of ["My Notes", "Bookmarks", "Add Note", "Add Bookmark"]) {
      assert.equal(await preview.getByRole("button", { name: label, exact: true }).count(), 0);
    }
    const previousSlide = preview.getByRole("button", { name: "Previous", exact: true });
    const nextSlide = preview.getByRole("button", { name: "Next", exact: true });
    const slideNav = preview.getByRole("navigation", { name: "Slide navigation" });
    const jumpToSlide = slideNav.getByRole("button", { name: "Jump to Slide", exact: true });
    const slideOptions = slideNav.getByRole("listbox", { name: "Jump to Slide" });
    assert(await previousSlide.isDisabled());
    assert(await nextSlide.isDisabled());
    await jumpToSlide.click();
    assert.equal(await slideOptions.getByRole("option", { name: "Slide 1", selected: true }).count(), 1);
    await meetPage.keyboard.press("Escape");
    await slideOptions.waitFor({ state: "hidden" });
    assert(await preview.isVisible());
    await previewButton.focus();
    await meetPage.keyboard.press("Tab");
    assert(await toolbarNotes.evaluate((element) =>
      element === element.getRootNode().activeElement &&
      element.matches(":focus-visible") &&
      getComputedStyle(element).outlineStyle !== "none" &&
      getComputedStyle(element).caretColor === "rgba(0, 0, 0, 0)"
    ), "A non-editable button should retain its keyboard focus ring without showing a caret");
    assert.equal(await previousSlide.locator("svg").count(), 1);
    assert.equal(await nextSlide.locator("svg").count(), 1);
    const indicator = await preview.locator(".live-preview-slide").boundingBox();
    const previousBounds = await previousSlide.boundingBox();
    const nextBounds = await nextSlide.boundingBox();
    assert(previousBounds.x + previousBounds.width <= indicator.x && indicator.x + indicator.width <= nextBounds.x);
    const dragResizeHandle = async (handle, dx, dy) => {
      const bounds = await preview.locator(`[data-resize="${handle}"]`).boundingBox();
      const x = bounds.x + bounds.width / 2;
      const y = bounds.y + bounds.height / 2;
      await meetPage.mouse.move(x, y);
      await meetPage.mouse.down();
      await meetPage.mouse.move(x + dx, y + dy, { steps: 5 });
      await meetPage.mouse.up();
    };
    await dragResizeHandle("left", -42, 0);
    const afterEdgeResize = await preview.boundingBox();
    assert.equal(afterEdgeResize.width, panelBounds.width + 42);
    assert.equal(afterEdgeResize.height, panelBounds.height);
    await dragResizeHandle("corner", -28, 38);
    const resizedPanel = await preview.boundingBox();
    assert.equal(resizedPanel.width, afterEdgeResize.width + 28);
    assert.equal(resizedPanel.height, afterEdgeResize.height + 38);

    const firstQuickNote = "Review the definitions of the two test types.";
    const secondQuickNote = "Compare normality assumptions with nonparametric tests.";
    const additionalQuickNote = "Try a practice question before class.";
    const initialQuickNote = "Review definitions.";
    const firstPanelBookmark = "Review the first slide before the quiz.";
    const secondPanelBookmark = "Return to this definition during revision.";
    await bookmarkButton.click();
    assert.equal(await noteField.getAttribute("placeholder"), "What makes this moment important?");
    await noteField.fill("Discard this bookmark draft");
    await cancelEntry.click();
    await bookmarkButton.click();
    assert.equal(await noteField.inputValue(), "");
    await saveEntry("Bookmark", firstPanelBookmark);
    await bookmarkButton.click();
    await viewSaved(1).click();
    await savedEntry(firstPanelBookmark).waitFor();
    assert(await noteField.isHidden());
    await entryPopup.getByRole("button", { name: "New Bookmark", exact: true }).click();
    assert(await savedList.isHidden());
    await saveEntry("Bookmark", secondPanelBookmark);
    await bookmarkButton.click();
    await saveEntry("Bookmark", "Temporary bookmark");
    await bookmarkButton.click();
    await viewSaved(3).click();
    await confirmEntryDeletion("Temporary bookmark", "bookmark", 2);
    await entryPopup.getByRole("button", { name: "New Bookmark", exact: true }).click();
    await cancelEntry.click();

    await toolbarNotes.hover();
    assert(await toolbar.getByText("Notes", { exact: true }).isVisible());
    await toolbarNotes.click();
    assert.equal(await quickNotes.getAttribute("placeholder"), "Write something important before you forget\u2026");
    assert(await entryPopup.getByRole("button", { name: "Save Note", exact: true }).isDisabled());
    const additionalNoteMoment = await entryMeta.textContent();
    await saveEntry("Note", additionalQuickNote);
    await toolbarNotes.click();
    const firstNoteMoment = await entryMeta.textContent();
    assert.match(firstNoteMoment, /^Slide 1 \u00b7 \d{2}:\d{2}$/);
    await quickNotes.fill(initialQuickNote);
    assert.notEqual(await quickNotes.evaluate((element) => getComputedStyle(element).caretColor), "rgba(0, 0, 0, 0)");
    await quickNotes.evaluate((element) => element.setSelectionRange(7, 7));

    // Slide 2: Keep recording and leave the note on its original slide while typing.
    await meetPage.evaluate(() => window.__setSimSlide(1, false));
    await meetPage.waitForTimeout(7000);
    await meetPage.evaluate(() => {
      window.__pushCaption(
        "Aaron Rovic De Castro",
        "Why use parametric test? Parametric tests require data to follow a normal distribution and apply to interval or ratio data.",
      );
    });
    await preview.getByRole("heading", { name: "Slide 2 of 2" }).waitFor();
    await preview.getByText("Parametric tests require data", { exact: false }).waitFor();
    assert.equal(await quickNotes.inputValue(), initialQuickNote);
    assert.equal(await entryMeta.textContent(), firstNoteMoment);
    assert(await quickNotes.evaluate((element) =>
      element.getRootNode().activeElement === element && element.selectionStart === 7
    ), "A newly captured slide should leave the note's focus and caret in place");
    await viewSaved(1).waitFor();
    await saveEntry("Note", initialQuickNote);

    await toolbarNotes.click();
    await viewSaved(2).click();
    assert(await quickNotes.isHidden());
    assert.equal(await savedList.evaluate((element) => getComputedStyle(element).overflowY), "auto");
    assert.equal(await savedEntry(initialQuickNote).locator("span").evaluate((element) =>
      getComputedStyle(element).textOverflow), "ellipsis");
    assert.equal(await savedEntry(initialQuickNote).locator("time").textContent(), firstNoteMoment.split(" \u00b7 ")[1]);
    assert.equal(await savedList.getByRole("button", { name: "Edit", exact: true }).count(), 0);
    await savedEntry(initialQuickNote).click();
    assert(await savedList.isHidden());
    assert.equal(await savedDetails.textContent(), initialQuickNote);
    await entryPopup.getByRole("button", { name: "Edit", exact: true }).click();
    await quickNotes.fill("Discard this note edit");
    await cancelEntry.click();
    assert.equal(await savedDetails.textContent(), initialQuickNote);
    await entryPopup.getByRole("button", { name: "Edit", exact: true }).click();
    await saveEntry("Note", firstQuickNote, true);
    assert.equal(await entryMeta.textContent(), firstNoteMoment, "Editing should preserve the original slide and timestamp");
    await entryPopup.getByRole("button", { name: "New Note", exact: true }).click();
    assert.equal(await quickNotes.inputValue(), "");
    await saveEntry("Note", "Temporary quick note");
    await toolbarNotes.click();
    await viewSaved(3).click();
    await confirmEntryDeletion("Temporary quick note", "note", 2);
    await entryPopup.getByRole("button", { name: "New Note", exact: true }).click();
    await saveEntry("Note", secondQuickNote);

    await previousSlide.click();
    await preview.getByRole("heading", { name: "Slide 1 of 2" }).waitFor();
    await preview.getByText("explain inferential statistics", { exact: false }).waitFor();
    await preview.getByText(firstQuickNote, { exact: true }).waitFor();
    await nextSlide.click();
    await preview.getByRole("heading", { name: "Slide 2 of 2" }).waitFor();
    assert(await nextSlide.isDisabled());
    await previousSlide.click();
    await preview.getByRole("heading", { name: "Slide 1 of 2" }).waitFor();
    await jumpToSlide.click();
    assert.deepEqual(await slideOptions.getByRole("option").allTextContents(), ["Slide 1", "Slide 2"]);
    assert(await slideOptions.getByRole("option", { name: "Slide 1", selected: true }).isVisible());
    await slideOptions.getByRole("option", { name: "Slide 2", exact: true }).click();
    await slideOptions.waitFor({ state: "hidden" });
    await preview.getByRole("heading", { name: "Slide 2 of 2" }).waitFor();
    await jumpToSlide.click();
    assert(await slideOptions.getByRole("option", { name: "Slide 2", selected: true }).isVisible());
    await preview.getByRole("heading", { name: "Slide 2 of 2" }).click();
    await slideOptions.waitFor({ state: "hidden" });
    assert(await nextSlide.isDisabled());
    await previewButton.click();
    assert(await preview.isHidden());
    const timerWhenClosed = await toolbar.locator("#jotdown-timer").textContent();
    const endConfirmation = meetPage.getByRole("dialog", { name: "End this capture?", exact: true });
    await toolbar.getByRole("button", { name: "End Capture", exact: true }).click();
    await endConfirmation.getByText("Save this lecture to My Library and open it for review.", { exact: true }).waitFor();
    await endConfirmation.getByRole("button", { name: "Keep Capturing", exact: true }).click();

    const bookmarkNote = "Review the normality assumption.";
    await bookmarkButton.click();
    await noteField.fill(bookmarkNote);
    const pinnedMoment = await entryMeta.textContent();
    assert.match(pinnedMoment, /^Slide 2 \u00b7 \d{2}:\d{2}$/);
    const bookmarkTime = pinnedMoment.split(" \u00b7 ")[1];

    // Slide 3: Keep the bookmark on Slide 2 when the presentation advances.
    await meetPage.evaluate(() => window.__setSimSlide(2, false));
    await meetPage.waitForTimeout(7000);
    await meetPage.evaluate(() => {
      window.__pushCaption(
        "Jhudilyn Mae Macalalad",
        "A t-test is a statistical tool used to compare means and determines whether a difference between groups is significant.",
      );
    });
    await meetPage.waitForTimeout(1400);

    assert.notEqual(await toolbar.locator("#jotdown-timer").textContent(), timerWhenClosed);
    assert.equal(await toolbar.locator("#jotdown-slides").textContent(), "3 Slides");
    assert.equal(await entryMeta.textContent(), pinnedMoment);
    await saveEntry("Bookmark", bookmarkNote);
    await bookmarkButton.click();
    assert.match(await entryMeta.textContent(), /^Slide 3 \u00b7 \d{2}:\d{2}$/);
    await saveEntry("Bookmark", "");

    await previewButton.click();
    await preview.getByRole("heading", { name: "Slide 3 of 3" }).waitFor();
    await preview.getByText("A t-test is a statistical tool", { exact: false }).waitFor();
    await bookmarkButton.click();
    await viewSaved(4).click();
    await savedEntry(bookmarkNote).click();
    assert.equal(await entryMeta.textContent(), pinnedMoment);
    await entryPopup.getByRole("button", { name: "Edit", exact: true }).click();
    assert.equal(await noteField.inputValue(), bookmarkNote);
    const editedInPanel = "Review normality before choosing a parametric test.";
    await saveEntry("Bookmark", editedInPanel, true);

    const bookmarksNav = dashPage.getByRole("navigation", { name: "Primary navigation" })
      .getByRole("button", { name: "Notes & Bookmarks", exact: true });
    const savedBookmarks = dashPage.getByRole("list", { name: "Saved notes and bookmarks" }).getByRole("listitem");
    const runAnnotationAction = async (row, name) => {
      await row.click({ button: "right" });
      await row.getByRole("group", { name: "Annotation actions" }).getByRole("button", { name, exact: true }).click();
    };
    await dashPage.bringToFront();
    await bookmarksNav.click();
    await dashPage.getByRole("group", { name: "Filter by item type" }).getByRole("button", { name: "Bookmarks", exact: true }).click();
    const liveBookmark = savedBookmarks.filter({ hasText: editedInPanel });
    await runAnnotationAction(liveBookmark, "Edit");
    const dashboardEditor = dashPage.getByRole("dialog", { name: "Edit bookmark note" });
    const editedInWorkspace = "Choose a parametric test after checking the normality assumption.";
    await dashboardEditor.getByRole("textbox", { name: "Bookmark note" }).fill(editedInWorkspace);
    await dashboardEditor.getByRole("button", { name: "Save Note" }).click();
    await meetPage.bringToFront();
    await savedDetails.filter({ hasText: editedInWorkspace }).waitFor({ timeout: 5000 });
    await entryPopup.getByRole("button", { name: "Edit", exact: true }).press("Escape");
    assert(await entryPopup.isHidden());
    assert(await preview.isVisible());

    const [extensionWorker] = context.serviceWorkers();
    const nativePopupOpened = await extensionWorker.evaluate(async (meetUrl) => {
      const [meetTab] = await chrome.tabs.query({ url: meetUrl });
      await chrome.windows.update(meetTab.windowId, { focused: true });
      try {
        await chrome.action.openPopup({ windowId: meetTab.windowId });
        return true;
      } catch (error) {
        if (!/active browser window|window.*focused/i.test(String(error))) throw error;
        return false;
      }
    }, meetPage.url());
    const popupCount = () => extensionWorker.evaluate(async () =>
      (await chrome.runtime.getContexts({ contextTypes: ["POPUP"] })).length
    );
    if (nativePopupOpened) {
      await preview.waitFor({ state: "hidden", timeout: 5000 });
      assert.equal(await popupCount(), 1, "Opening the Chrome action popup should dismiss the Meet panel");
      // CDP can dispatch a page click while the Chrome popup still has browser focus.
      await previewButton.click();
      assert(await preview.isHidden(), "The native popup should take precedence over Live Preview");
      await dashPage.bringToFront();
      if (await popupCount()) {
        await dashPage.evaluate(() => chrome.extension.getViews({ type: "popup" })[0]?.close());
        console.log("      Native popup dismissal used the popup window's close action because CDP did not move browser focus.");
      }
      for (let attempt = 0; attempt < 20 && await popupCount(); attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      assert.equal(await popupCount(), 0);
    } else {
      const popupPage = await context.newPage();
      await popupPage.goto(`chrome-extension://${extId}/popup.html`, { waitUntil: "domcontentloaded" });
      await popupPage.getByRole("heading", { name: "Capturing your lecture…" }).waitFor({ timeout: 5000 });
      await preview.waitFor({ state: "hidden", timeout: 5000 });
      await popupPage.close();
      console.log("      Popup handoff used the popup page because Chromium had no focused browser window.");
    }
    await meetPage.bringToFront();
    await previewButton.click();
    await preview.getByRole("heading", { name: "Slide 3 of 3" }).waitFor();
    const desktopViewport = meetPage.viewportSize();
    await meetPage.setViewportSize({ width: 390, height: 520 });
    await meetPage.waitForFunction(() => {
      const panel = document.getElementById("jotdown-overlay-root")?.shadowRoot?.getElementById("jotdown-live-preview");
      const bounds = panel?.getBoundingClientRect();
      return bounds && bounds.width > 0 && bounds.left >= 0 && bounds.right <= window.innerWidth;
    });
    const narrowPanel = await preview.boundingBox();
    const meetControls = await meetPage.locator("#leave-call-btn").boundingBox();
    assert(narrowPanel && narrowPanel.x >= 0 && narrowPanel.x + narrowPanel.width <= 390);
    assert(meetControls && narrowPanel.y + narrowPanel.height <= meetControls.y, "Keep Meet call controls clear on small screens");
    await toolbarNotes.click();
    const narrowNotePopup = await entryPopup.boundingBox();
    assert(narrowNotePopup && narrowNotePopup.x >= 0 && narrowNotePopup.x + narrowNotePopup.width <= 390);
    assert(narrowNotePopup.y >= 0 && narrowNotePopup.y + narrowNotePopup.height <= 520);
    await cancelEntry.click();
    const closePreview = preview.getByRole("button", { name: "Close Live Preview" });
    await closePreview.click();
    assert(await preview.isHidden());
    assert.equal(await previewButton.getAttribute("aria-expanded"), "false");
    assert(await previewButton.evaluate((button) => button.getRootNode().activeElement === button));
    await meetPage.setViewportSize(desktopViewport);
    await previewButton.click();
    await preview.waitFor({ state: "visible" });
    await previewButton.press("Escape");
    assert(await preview.isHidden());
    console.log("      PASS: Live Preview navigation, explicit Save and Cancel, multiple entries, confirmed deletion, and popup handoff.");

    // Slide 4: Same-template transition ("Problem Statement")
    await meetPage.evaluate(() => window.__setSimSlide(3, false));
    await meetPage.waitForTimeout(7000);
    await meetPage.evaluate(() => {
      window.__pushCaption(
        "Jhudilyn Mae Macalalad",
        "In a Data Analysis class, the instructor administered a ten-item quiz to male and female students.",
      );
    });
    await meetPage.waitForTimeout(1400);

    // Preserve an imperfect Meet caption as captured on Slide 4.
    await meetPage.evaluate(() => {
      window.__pushCaption(
        "Jhudilyn Mae Macalalad",
        "Temperature mismo. El cupras. So, enjoy Bayan! Reindeer effectiven. Uh, Par. Super! Young.",
      );
    });
    await meetPage.waitForTimeout(1200);

    // Red pen underline on Slide 4 — MUST NOT create a duplicate Slide 5!
    await meetPage.evaluate(() => window.__setSimSlide(3, true));
    await meetPage.waitForTimeout(7000);

    console.log("[4/6] Simulated 4 same-template slides + red pen annotation + multi-speaker + gibberish captions");

    await dashPage.bringToFront();
    await dashPage.waitForTimeout(1000);
    const liveDashInfo = await dashPage.evaluate(() => ({
      thumbs: document.querySelectorAll(".slide-thumb").length,
      head: document.querySelector(".slide-viewer .card-head h2")?.textContent || "",
    }));
    console.log(
      `[5/6] Live Dashboard (NO refresh): ${liveDashInfo.thumbs} slide thumbs visible | Auto-followed to: "${liveDashInfo.head.trim()}"`,
    );

    const activePopup = await context.newPage();
    await activePopup.goto(`chrome-extension://${extId}/popup.html`, { waitUntil: "domcontentloaded" });
    await activePopup.getByRole("heading", { name: "Capturing your lecture…" }).waitFor({ timeout: 5000 });
    await activePopup.bringToFront();
    const metrics = activePopup.locator(".recording-metrics dd");
    assert.equal(await metrics.first().textContent(), "4");
    assert(Number(await metrics.nth(1).textContent()) > 0, "Recording popup did not receive the live word count");

    const editedSubject = "Database Systems";
    const editActiveSubject = activePopup.getByRole("button", { name: "Edit subject" });
    await editActiveSubject.click();
    const subjectInput = activePopup.getByRole("textbox", { name: "Subject" });
    await subjectInput.fill("");
    await activePopup.getByRole("button", { name: "Save", exact: true }).click();
    await activePopup.locator("span.capture-subject-name").filter({ hasText: "Enter lecture title…" }).waitFor();
    await editActiveSubject.click();
    await subjectInput.fill(editedSubject);
    await subjectInput.press("Enter");
    await activePopup.locator("strong.capture-subject-name").filter({ hasText: editedSubject }).waitFor();
    await activePopup.getByRole("button", { name: "End Capture", exact: true }).click();
    await endConfirmation.getByRole("button", { name: "Save & Review", exact: true }).click();
    const savedLectureNotice = dashPage.getByRole("dialog", { name: "Lecture saved!", exact: true });
    const successMascot = savedLectureNotice.locator('.jot-mascot[data-mood="success"] [data-bubble]');
    assert.match(await successMascot.getAttribute("src"), /\/05_Success\.bubble\.webp$/);
    await savedLectureNotice.getByRole("button", { name: "Done", exact: true }).click();
    await activePopup.close();
    await meetPage.waitForTimeout(1500);

    const finalLecture = await dashPage.evaluate(async () => {
      const stored = await chrome.storage.local.get(["lastCompletedLectureId"]);
      const targetId = stored.lastCompletedLectureId;
      return await new Promise((resolve, reject) => {
        const req = indexedDB.open("jotdown-db", 2);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction("lectures", "readonly");
          const getReq = tx.objectStore("lectures").get(targetId);
          getReq.onsuccess = () => resolve(getReq.result || null);
          getReq.onerror = () => reject(getReq.error);
        };
        req.onerror = () => reject(req.error);
      });
    });

    console.log("[6/6] Verifying persisted IndexedDB lecture...");
    assert(finalLecture, "Final lecture was not found in IndexedDB!");
    assert.equal(finalLecture.subjectId, "cs311", "The edited subject should be saved with the recording");
    assert.equal(
      finalLecture.title,
      editedSubject,
      `Edited subject must update lecture.title for Library and PDF/MD exports (got "${finalLecture.title}")`,
    );

    const slideCount = finalLecture.slides.length;
    const firstSlideNotes = finalLecture.slides[0].quickNotes;
    assert.deepEqual(firstSlideNotes.map(({ text }) => text).sort(), [firstQuickNote, additionalQuickNote].sort());
    assert.equal(firstSlideNotes.find(({ text }) => text === firstQuickNote).time, firstNoteMoment.split(" · ")[1]);
    assert.equal(firstSlideNotes.find(({ text }) => text === additionalQuickNote).time, additionalNoteMoment.split(" · ")[1]);
    assert.deepEqual(finalLecture.slides[1].quickNotes.map(({ text }) => text), [secondQuickNote]);
    const allSegs = finalLecture.slides.flatMap((s) => s.transcript || []);
    const speakers = [...new Set(allSegs.map((s) => s.speaker))];
    const languageMentions = allSegs.flatMap((s) => s.text.match(/English \(Australia\)/g) || []);
    const hasAvatars = allSegs.some((s) => Boolean(s.avatarUrl));
    const hasAllImages = finalLecture.slides.every((s) => Boolean(s.imageDataUrl));
    const allSlidesAligned = finalLecture.slides.every((s) => (s.transcript || []).length >= 1);
    const refErrors = consoleErrors.filter((e) => /ReferenceError|TypeError|wordCount/i.test(e));

    console.log(`      Slides captured:   ${slideCount} (expected 4 — zero duplicate from red pen!)`);
    console.log(`      Live thumbs sync:  ${liveDashInfo.thumbs} (synced without Ctrl+Shift+R!)`);
    console.log(`      Per-slide aligned: ${allSlidesAligned} (${finalLecture.slides.map((s) => `S${s.number}:${s.transcript.length}`).join(", ")})`);
    console.log(`      Captions saved:    ${allSegs.length}`);
    console.log(`      Speakers detected: ${speakers.join(", ")}`);
    console.log(`      Avatars captured:  ${hasAvatars}`);
    console.log(`      JS runtime errors: ${refErrors.length}`);

    assert.equal(slideCount, 4, `Expected exactly 4 slides (no red-pen duplicate), got ${slideCount}`);
    assert(liveDashInfo.thumbs >= 4, `Dashboard did not live-sync all 4 slides without refresh (got ${liveDashInfo.thumbs})`);
    assert.equal(liveDashInfo.head.trim(), "Slide 4", `Dashboard did not auto-follow to Slide 4 (got "${liveDashInfo.head}")`);
    const captionVisibility = await meetPage.locator("#captions-region").evaluate((region) => ({
      enabled: window.__simState.ccEnabled,
      opacity: getComputedStyle(region).opacity,
      pointerEvents: getComputedStyle(region).pointerEvents,
    }));
    assert.deepEqual(captionVisibility, { enabled: false, opacity: "0.8", pointerEvents: "auto" });
    assert(finalLecture.slides[3].transcript.some((segment) => segment.text.includes("administered a ten-item quiz")));
    console.log("      PASS: Stop restored the original caption visibility and turned off captions enabled by JotDown.");
    assert.equal(allSlidesAligned, true, "Every slide should have its synced caption(s)");
    assert(hasAllImages, "One or more slides missing imageDataUrl");
    assert(speakers.includes("Jhudilyn Mae Macalalad"), "Missing primary speaker");
    assert(speakers.includes("Aaron Rovic De Castro"), "Missing second speaker");
    assert.equal(hasAvatars, true, "Missing speaker avatar URLs");
    assert.equal(languageMentions.length, 1, "Only the spoken mention of English (Australia) should be saved");
    assert(finalLecture.slides[0].transcript.some((segment) => segment.text.includes(spokenExample)));
    assert.equal(refErrors.length, 0, `JS errors detected: ${refErrors.join(" | ")}`);

    await dashPage.locator(".slide-viewer .card-head h2").filter({ hasText: /^Slide 1$/ }).waitFor();
    const myNotes = dashPage.getByRole("tab", { name: "Notes & Bookmarks", exact: true });
    const reviewTabs = dashPage.getByRole("tablist", { name: "Notes and bookmarks", exact: true });
    const showQuickNotes = () => reviewTabs.getByRole("tab", { name: "Quick Notes", exact: true }).click();
    const showReviewBookmarks = () => reviewTabs.getByRole("tab", { name: "Bookmarks", exact: true }).click();
    const quickNoteRows = dashPage.getByRole("list", { name: "Quick Notes", exact: true }).getByRole("listitem");
    const reviewBookmarkRows = dashPage.getByRole("list", { name: "Bookmarks", exact: true }).getByRole("listitem");
    const noteRow = (text) => quickNoteRows.filter({ has: dashPage.getByText(text, { exact: true }) });
    const reviewBookmark = (text) => reviewBookmarkRows.filter({ has: dashPage.getByText(text, { exact: true }) });
    await myNotes.click();
    await reviewTabs.getByRole("tab", { name: "Study Notes", exact: true }).click();
    assert(await dashPage.getByLabel("Editable study notes").isVisible());
    await showQuickNotes();
    await noteRow(firstQuickNote).waitFor();
    assert.equal(await quickNoteRows.count(), 3);
    const noteTimes = await quickNoteRows.locator("time").allTextContents();
    assert.deepEqual(noteTimes, [...noteTimes].sort(), "Captured notes are displayed in chronological order");
    assert.equal(await noteRow(firstQuickNote).locator("time").textContent(), firstNoteMoment.split(" · ")[1]);
    assert(await noteRow(secondQuickNote).getByText("Slide 2", { exact: true }).isVisible());
    await showReviewBookmarks();
    assert.equal(await reviewBookmarkRows.count(), 4);
    const bookmarkTimes = await reviewBookmarkRows.locator("time").allTextContents();
    assert.deepEqual(bookmarkTimes, [...bookmarkTimes].sort(), "Captured bookmarks are displayed in chronological order");

    await reviewBookmark(editedInWorkspace).getByRole("button", { name: "Go to Moment", exact: true }).click();
    const bookmarkMoment = dashPage.locator("[data-annotation-target]");
    await bookmarkMoment.getByText(editedInWorkspace, { exact: true }).waitFor();
    assert.equal(await bookmarkMoment.locator("time").textContent(), bookmarkTime);
    await dashPage.locator(".slide-viewer .card-head h2").filter({ hasText: /^Slide 2$/ }).waitFor();
    await myNotes.click();
    await showQuickNotes();

    await runAnnotationAction(noteRow(firstQuickNote), "Edit");
    const quickNoteEditor = dashPage.getByRole("dialog", { name: "Edit quick note", exact: true });
    const reviewQuickNote = quickNoteEditor.getByRole("textbox", { name: "Quick note", exact: true });
    assert.equal(await reviewQuickNote.inputValue(), firstQuickNote);
    const editedQuickNote = "Review definitions and try two practice questions.";
    await reviewQuickNote.fill(editedQuickNote);
    await quickNoteEditor.getByRole("button", { name: "Save Note", exact: true }).click();
    await dashPage.getByText("Quick note saved.", { exact: true }).waitFor();
    await noteRow(editedQuickNote).waitFor();
    const deleteReviewNote = () => noteRow(additionalQuickNote).getByRole("button", { name: "Delete Quick Note", exact: true }).click();
    await deleteReviewNote();
    const deleteNoteDialog = await deleteConfirmation(dashPage, "Delete this quick note?");
    await deleteNoteDialog.getByRole("button", { name: "Cancel" }).click();
    assert(await noteRow(additionalQuickNote).isVisible());
    await deleteReviewNote();
    await deleteNoteDialog.getByRole("button", { name: "Delete", exact: true }).click();
    await dashPage.getByText("Quick note deleted.", { exact: true }).waitFor();
    await noteRow(additionalQuickNote).waitFor({ state: "detached" });

    await showReviewBookmarks();
    await runAnnotationAction(reviewBookmark(firstPanelBookmark), "Edit");
    const reviewBookmarkEditor = dashPage.getByRole("dialog", { name: "Edit bookmark note", exact: true });
    const editedReviewBookmark = "Revisit slide one before the quiz.";
    await reviewBookmarkEditor.getByRole("textbox", { name: "Bookmark note", exact: true }).fill(editedReviewBookmark);
    await reviewBookmarkEditor.getByRole("button", { name: "Save Note", exact: true }).click();
    await reviewBookmark(editedReviewBookmark).waitFor();

    await bookmarksNav.click();
    const annotatedBookmark = savedBookmarks.filter({ hasText: editedInWorkspace });
    await annotatedBookmark.getByText(editedInWorkspace, { exact: false }).waitFor();
    await annotatedBookmark.getByText(editedSubject, { exact: true }).waitFor();
    await annotatedBookmark.getByText(bookmarkTime, { exact: true }).waitFor();
    await annotatedBookmark.getByText("Slide 2", { exact: true }).waitFor();
    await savedBookmarks.getByText(editedReviewBookmark, { exact: true }).waitFor();
    await savedBookmarks.getByText(secondPanelBookmark, { exact: false }).waitFor();
    assert.equal(await savedBookmarks.count(), 4, "Cancel should discard its draft and a blank note should still save");
    const plainBookmark = savedBookmarks.filter({ hasText: "Slide 3 (" });
    assert.equal(await plainBookmark.count(), 1);
    assert.match(await plainBookmark.getByRole("heading").textContent(), /^Slide 3 \(\d{2}:\d{2}\)$/);

    const lectureFilter = dashPage.getByRole("button", { name: /^Filter by:/ });
    const selectLectureFilter = async (name) => {
      await lectureFilter.click();
      await dashPage.getByRole("option", { name, exact: true }).click();
    };
    assert.equal(await lectureFilter.getAttribute("title"), "All Lectures");
    await selectLectureFilter(editedSubject);
    assert.equal(await savedBookmarks.count(), 4);

    const bookmarkSearch = dashPage.getByRole("textbox", { name: "Search notes and bookmarks" });
    await bookmarkSearch.fill("NORMALITY ASSUMPTION");
    assert.equal(await savedBookmarks.count(), 1);
    await bookmarkSearch.clear();
    await selectLectureFilter("All Lectures");
    const newestFirst = await savedBookmarks.allTextContents();
    const bookmarkSort = dashPage.getByRole("combobox", { name: "Sort notes and bookmarks" });
    await bookmarkSort.selectOption("oldest");
    assert.deepEqual(await savedBookmarks.allTextContents(), [...newestFirst].reverse());
    await bookmarkSort.selectOption("newest");

    await selectLectureFilter(editedSubject);
    await bookmarkSearch.fill("NORMALITY ASSUMPTION");
    await bookmarkSort.selectOption("oldest");
    await savedBookmarks.getByRole("button", { name: "Go to Moment", exact: true }).click();
    await dashPage.locator(".slide-viewer .card-head").getByRole("heading", {
      name: finalLecture.slides[1].title,
      exact: true,
    }).waitFor();
    await dashPage.getByRole("button", { name: "Back to Notes & Bookmarks", exact: true }).click();
    assert.equal(await lectureFilter.getAttribute("title"), editedSubject);
    assert.equal(await bookmarkSearch.inputValue(), "NORMALITY ASSUMPTION");
    assert.equal(await bookmarkSort.inputValue(), "oldest");
    await bookmarkSearch.clear();
    await selectLectureFilter("All Lectures");
    await bookmarkSort.selectOption("newest");

    await annotatedBookmark.getByRole("button", { name: "Delete Bookmark", exact: true }).click();
    const bookmarkDelete = await deleteConfirmation(dashPage, "Delete this bookmark?");
    await bookmarkDelete.getByRole("button", { name: "Cancel", exact: true }).click();
    assert.equal(await savedBookmarks.count(), 4);

    await runAnnotationAction(annotatedBookmark, "Edit");
    const noteEditor = dashPage.getByRole("dialog", { name: "Edit bookmark note" });
    const editorField = noteEditor.getByRole("textbox", { name: "Bookmark note" });
    assert.equal(await editorField.inputValue(), editedInWorkspace);
    const editedNote = "Compare normality assumptions with nonparametric tests.";
    await editorField.fill(editedNote);
    await noteEditor.getByRole("button", { name: "Save Note" }).click();
    await savedBookmarks.getByText(editedNote, { exact: true }).waitFor();

    const lec1Id = finalLecture.id;
    await context.route("https://meet.google.com/jot-test-sim2", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: buildSimulatedMeetHtml().replace("Meet - jot-test-sim", "Meet - jot-test-sim2"),
      });
    });

    const meetPage2 = await context.newPage();
    meetPage2.on("pageerror", (err) => consoleErrors.push(String(err)));
    await meetPage2.goto("https://meet.google.com/jot-test-sim2", { waitUntil: "domcontentloaded" });
    await meetPage2.locator("#jotdown-meet-prompt").waitFor({ timeout: 6000 });
    await startFromMeetPrompt(meetPage2, "", editedSubject);
    await meetPage2.locator("#jotdown-pill").waitFor({ timeout: 8000 });
    await meetPage2.waitForFunction(() => window.__simState?.ccEnabled === true, { timeout: 6000 });
    await meetPage2.evaluate(() => {
      window.__pushCaption("Prof. Reyes", "Second meeting verified for auto-stop on red Leave call button.");
    });
    await meetPage2.waitForTimeout(1400);
    await meetPage2.getByRole("button", { name: "Live Preview", exact: true }).click();
    const restoredPanel = meetPage2.getByRole("region", { name: "Live Preview" });
    await restoredPanel.waitFor();
    const restoredBounds = await restoredPanel.boundingBox();
    assert.equal(restoredBounds.width, resizedPanel.width);
    assert.equal(restoredBounds.height, resizedPanel.height);

    await meetPage2.locator("#leave-call-btn").click();
    await meetPage2.waitForFunction(
      () => {
        const host = document.getElementById("jotdown-overlay-root");
        return !host?.shadowRoot?.getElementById("jotdown-pill");
      },
      { timeout: 6000 },
    );
    await meetPage2.waitForTimeout(1200);

    const postLeaveState = await dashPage.evaluate(async () => {
      const stored = await chrome.storage.local.get(["isCapturing", "lastCompletedLectureId", "subject"]);
      const db = await new Promise((res, rej) => {
        const req = indexedDB.open("jotdown-db", 2);
        req.onsuccess = () => res(req.result);
        req.onerror = () => rej(req.error);
      });
      const allLectures = await new Promise((res) => {
        const g = db.transaction("lectures", "readonly").objectStore("lectures").getAll();
        g.onsuccess = () => res(g.result.filter((l) => !l.deleted));
      });
      return { stored, ids: allLectures.map((l) => l.id), count: allLectures.length };
    });

    assert.equal(postLeaveState.stored.isCapturing, false, "JotDown should auto-stop when Meet Leave call is clicked!");
    assert.equal(postLeaveState.stored.subject, "", "Leaving the subject blank should not save an assumed subject");
    assert(
      postLeaveState.stored.lastCompletedLectureId && postLeaveState.stored.lastCompletedLectureId !== lec1Id,
      "Second lecture should be recorded as lastCompletedLectureId after Meet Leave call!",
    );
    console.log("      PASS: Red Leave Call button auto-stopped JotDown, removed pill, and redirected to Dashboard!");

    await dashPage.reload({ waitUntil: "domcontentloaded" });
    await dashPage.waitForTimeout(1000);
    await dashPage.locator('button:has-text("Recordings")').click();
    await dashPage.waitForTimeout(500);

    const libraryCheck = await dashPage.evaluate(async (lectureId) => {
      const db = await new Promise((res, rej) => {
        const req = indexedDB.open("jotdown-db", 2);
        req.onsuccess = () => res(req.result);
        req.onerror = () => rej(req.error);
      });
      const recordings = await new Promise((res) => {
        const g = db.transaction("lectures", "readonly").objectStore("lectures").getAll();
        g.onsuccess = () => res(g.result.filter((l) => !l.deleted));
      });
      const rowTitles = Array.from(document.querySelectorAll(".recording-row strong, .recording-title")).map(
        (el) => el.textContent?.trim() || "",
      );
      return {
        ids: recordings.map((lecture) => lecture.id),
        quickNotes: recordings.find((lecture) => lecture.id === lectureId)?.slides[0]?.quickNotes.map(({ text }) => text),
        rowTitles,
      };
    }, lec1Id);

    assert(libraryCheck.ids.includes(lec1Id), "First captured lecture vanished after second real Meet session + reload!");
    assert(
      libraryCheck.ids.includes(postLeaveState.stored.lastCompletedLectureId),
      "Second captured lecture missing after reload!",
    );
    assert.equal(libraryCheck.ids.length, 2, "A fresh library should contain only the two captures");
    assert.deepEqual(libraryCheck.quickNotes, [editedQuickNote], "Lecture Review quick-note edits and deletes should persist after reload");
    console.log(
      `      Multi-session DB:  ${libraryCheck.ids.length} active lectures persisted (Meeting #1 + Meeting #2 both intact!)`,
    );

    await bookmarksNav.click();
    await dashPage.getByRole("group", { name: "Filter by item type" }).getByRole("button", { name: "Bookmarks", exact: true }).click();
    const persistedBookmark = await extensionWorker.evaluate(async ({ lectureId, note }) =>
      (await JotDownDB.getLectureBookmarks(lectureId)).filter((bookmark) => bookmark.note === note),
    { lectureId: lec1Id, note: editedNote });
    assert.equal(persistedBookmark.length, 1, "The edited bookmark should be saved once on the original lecture");
    assert.equal(persistedBookmark[0].timestamp, bookmarkTime);
    await savedBookmarks.getByRole("heading", { name: editedNote, exact: true }).first().waitFor();
    console.log("      PASS: Bookmark draft preserved its moment, optional notes saved, and edits persisted after reload.");

    console.log("\nALL E2E CHECKS PASSED 100%!\n");
  } finally {
    await context.close();
    fs.rmSync(tempProfile, { recursive: true, force: true });
  }
}

async function runLiveMeetYouTubeWorkflow() {
  console.log("\n=== JotDown Live Workflow (Real Google Meet + Real YouTube Lecture) ===\n");
  ensureDistBuilt();

  const executablePath = ensureChromiumExecutable();
  fs.mkdirSync(PROFILE_DIR, { recursive: true });

  const context = await chromium.launchPersistentContext(PROFILE_DIR, {
    headless: false,
    executablePath,
    viewport: { width: 1366, height: 820 },
    args: [
      `--disable-extensions-except=${DIST_DIR}`,
      `--load-extension=${DIST_DIR}`,
      "--auto-select-tab-capture-source-by-title=YouTube",
      "--autoplay-policy=no-user-gesture-required",
      "--use-fake-ui-for-media-stream",
    ],
  });

  const extId = await getExtensionId(context);
  console.log(`[1/5] Chromium launched with JotDown (${extId}) & persistent profile (.e2e-profile/)`);

  const ytPage = context.pages()[0] || (await context.newPage());
  await ytPage.goto(YOUTUBE_URL, { waitUntil: "domcontentloaded" });
  console.log(`[2/5] Opened YouTube tab: ${YOUTUBE_URL}`);

  const meetPage = await context.newPage();
  await meetPage.goto("https://meet.google.com/new", { waitUntil: "domcontentloaded" });
  console.log("[3/5] Opened meet.google.com/new");
  console.log("      (If this is your first run, sign into Google once in the opened browser — your session will be saved in .e2e-profile/.)");
  console.log("      Waiting for active Google Meet call toolbar...");

  // Wait up to 3 minutes for user to sign in (first time only) & enter the Meet call
  await meetPage.waitForSelector('button[aria-label*="Leave call" i], button[aria-label*="Present now" i], button[aria-label*="Share screen" i]', {
    timeout: 180000,
  });
  console.log("[4/5] Joined real Google Meet call! Starting screen share of YouTube tab + JotDown capture...");

  // Attempt to click Present Now / Share Screen (Chrome flag auto-selects the YouTube tab!)
  try {
    const shareBtn = meetPage.locator('button[aria-label*="Present now" i], button[aria-label*="Share screen" i]').first();
    if (await shareBtn.isVisible({ timeout: 3000 })) {
      await shareBtn.click();
      await meetPage.waitForTimeout(800);
      const tabOption = meetPage.locator('[role="menuitem"]:has-text("A tab"), li:has-text("A tab")').first();
      if (await tabOption.isVisible({ timeout: 2500 })) {
        await tabOption.click();
      }
    }
  } catch {
    console.log("      (If Meet prompted a manual share option, click the YouTube tab to present it.)");
  }

  // Open JotDown Popup -> Start Capture on the real Meet tab (with inject fallback)
  const popupPage = await context.newPage();
  await popupPage.goto(`chrome-extension://${extId}/popup.html`, { waitUntil: "domcontentloaded" });
  await popupPage.waitForTimeout(500);
  await meetPage.bringToFront();
  const startResult = await popupPage.evaluate(async (subject) => {
    const tabs = await chrome.tabs.query({ url: "https://meet.google.com/*" });
    const meetTab = tabs[0];
    if (!meetTab?.id) throw new Error("Real Meet tab not found");
    await chrome.storage.local.set({ subject, whisperMode: "auto" });
    const payload = { action: "START_CONFIRMED_CAPTURE", subject, permissionConfirmed: true };
    try {
      const response = await chrome.tabs.sendMessage(meetTab.id, payload);
      if (response) return response;
    } catch {
      // The Meet tab may have opened before the extension loaded.
    }
    await chrome.scripting.executeScript({ target: { tabId: meetTab.id }, files: ["content.js"] });
    return chrome.tabs.sendMessage(meetTab.id, payload);
  }, SUBJECT_LABEL);
  assert.equal(startResult?.status, "started");
  await popupPage.close();

  await meetPage.locator("#jotdown-pill").waitFor();

  console.log(`[5/5] Recording live for ${LIVE_DURATION_SEC}s... (YouTube + real Meet + JotDown active)`);
  console.log("      Tip: To also test Hybrid Whisper tab audio recording in live mode, start via the JotDown toolbar icon once.");
  await meetPage.waitForTimeout(LIVE_DURATION_SEC * 1000);

  // Stop & open Review Dashboard (leave browser open so user can inspect the captured lecture & PDF!)
  await meetPage.evaluate(() => {
    document.getElementById("jotdown-overlay-root").shadowRoot.getElementById("btn-stop").click();
  });
  await meetPage.getByRole("dialog", { name: "End this capture?" }).getByRole("button", { name: "Save & Review" }).click();

  console.log("\nLive test session completed and Review Dashboard opened! Close Chromium when done reviewing.\n");
}

if (isLiveMode) {
  runLiveMeetYouTubeWorkflow().catch((err) => {
    console.error("\nLIVE WORKFLOW ERROR:", err);
    process.exit(1);
  });
} else {
  runSimulatedE2E().catch((err) => {
    console.error("\nE2E WORKFLOW FAILED:", err);
    process.exit(1);
  });
}
