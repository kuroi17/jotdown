<p align="center">
<img src="public/logo.png" alt="JotDown mascot" width="160">
</p>
 
<h1 align="center">JotDown</h1>
 
<p align="center">
  <b>You Listen. Jot's Got It.</b>
</p>

<p align="center">
   <i>JotDown turns your online lectures into organized, accessible study</i> <br>
   <i>materials, so you can stay focused now and study better later.</i>
</p>
 
<p align="center">
  <img src="https://img.shields.io/badge/version-1.0.0-7c3aed" alt="Version 1.0.0">
  <img src="https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?logo=googlechrome&logoColor=white" alt="Chrome Manifest V3">
   <img src="https://img.shields.io/badge/npm-%E2%89%A5%2010-CB3837?logo=npm&logoColor=white" alt="npm 10 or newer">
  <img src="https://img.shields.io/badge/node-%E2%89%A5%2022.12-339933?logo=nodedotjs&logoColor=white" alt="Node 22.12 or newer">
</p>

<p align="center">
   <b>Asilo, Sofhia Aubrey M.</b><br>
   <b>Ponce, Jyvhan Earl D.</b><br>
   <b>Salem, Jillian Ayesa T.</b>
</p>



## Table of Contents

1. [Development and Installation](#1-development-and-installation)
2. [How to Use JotDown](#2-how-to-use-jotdown)
3. [What JotDown Does](#3-what-jotdown-does)
4. [Technology Stack](#4-technology-stack)
5. [Architecture Overview](#5-architecture-overview)
6. [Dependencies](#6-dependencies)
7. [Commands and Testing](#7-commands-and-testing)
8. [Troubleshooting](#8-troubleshooting)
9. [Privacy and Internet Use](#9-privacy-and-internet-use)
10. [Project Structure](#10-project-structure)
11. [Known Limitations and Future Improvements](#11-known-limitations-and-future-improvements)
12. [Academic Context](#12-academic-context)

---

## 1. Development and Installation

### Prerequisites

- **Google Chrome**, latest version (check at `chrome://settings/help`). Edge or Brave may also work because they are based on Chromium, but only Chrome is tested.
- **Node.js 22.12 or newer** (20.19+ also works). Get the LTS version at <https://nodejs.org>. Check with `node -v`.
- **npm**, which comes with Node.js. Check with `npm -v`.
- **Git**, to clone the project. Check with `git --version`.
- **Git LFS**, because images and other large files are stored with Git LFS. Install it from <https://git-lfs.com>, then check with `git lfs version`. Without it, the images download as small text files instead of real images. If you already cloned without it, run `git lfs pull` inside the project folder.
- **Optional:** [mise](https://mise.jdx.dev). Run `mise install` in the project folder to get the Node version pinned in `.mise.toml` (Node 22).

### Setup

#### Option A — Quick Install (Pre-built Extension, No Build Required)

If you just want to use JotDown in Chrome without cloning the repository or installing Node.js:

1. Download **`JotDown-v1.0.0-chrome-extension.zip`** from the [latest GitHub Release](https://github.com/kuroi17/jotdown/releases/latest).
2. Extract the `.zip` file to a permanent folder on your computer.
3. Open Chrome and go to `chrome://extensions`.
4. Turn on **Developer mode** (top-right), click **Load unpacked** (top-left), and select the extracted folder (the one containing `manifest.json`).
5. Click the puzzle icon in the toolbar and **pin** JotDown so its icon is always visible.

#### Option B — Build from Source

**Step 1 — Install and build** (run in a terminal):

```bash
git lfs install
git clone https://github.com/kuroi17/jotdown.git
cd jotdown
npm install
npm run build
```

This installs all [dependencies](#6-dependencies) and creates the **`dist/`** folder. `dist/` is the extension, and it is not saved in Git, so you always build it yourself.

**Step 2 — Load it in Chrome:**

1. Open Chrome and go to `chrome://extensions`.
2. Turn on **Developer mode** (switch in the top-right corner).
3. Click **Load unpacked** (top-left).
4. Choose the **`dist`** folder inside the project (not the main `jotdown` folder).
5. Click the puzzle icon in the toolbar and **pin** JotDown so its icon is always visible.

**After you change the code:** run `npm run build`, click **reload (↻)** on JotDown in `chrome://extensions`, then refresh your Meet tab.

**To work on the dashboard design only:** run `npm run dev` and open <http://localhost:8443>. Changes show right away, but capture does not work there.

---

## 2. How to Use JotDown

### Quick Start

1. **Capture:** Join your class on Google Meet, open JotDown, enter a lecture title, confirm permission, and click **Start Capture**.
2. **Save & Review:** Click **End Capture**, then **Save & Review**. JotDown saves the lecture in **My Library** and opens it in the review dashboard.
3. **Export:** From the review dashboard, open **Export** and choose **Export as Markdown** or **Export as PDF**.

The steps below explain each part in more detail.

### Before the lecture

1. Join your class on **Google Meet** (`meet.google.com`) in Chrome.
2. Start capture in one of two ways:
   - Click the **JotDown icon** in the toolbar, or
   - Click **Set Up Capture** on the "Capture this lecture with JotDown?" prompt that appears in the Meet tab.
3. The first time, read the privacy summary (**Captured / Not Captured / Processed Locally**) and click **Continue**.
4. Type a lecture title in **Subject** (for example, "Data Analysis – Week 5").
5. Choose whether **Whisper Audio Backup** is on. Leave it on if you are not sure — it uses audio from the Meet tab to check the transcript on your device.
6. Click **Review Permission**.
7. Tick **"The instructor has allowed capture for personal study."** If you need to ask your teacher, click **Copy notice** to copy a ready-made message.
8. Click **Start Capture**.

> **Important:** Only capture a class when your instructor allows it.

### During the lecture

A small JotDown bar appears in the Meet tab. You can drag it anywhere on the screen.

<p align="center">
  <img width="672" height="378" alt="JotDown Lesson Capture and Live Preview" src="https://github.com/user-attachments/assets/0773d025-7df4-4591-9557-5cd6dce51c33" />
</p>

| Button | What it does |
|---|---|
| **Live Preview** | Shows the slides captured so far. |
| **Notes** | Adds a quick note to the current slide. |
| **Bookmark** | Marks an important moment on the current slide. |
| **Hide / Show Meet Captions** | Hides the caption box on your screen. JotDown keeps reading captions in the background. |
| **Pause / Resume** | Stops and restarts capturing. |
| **End Capture** | Finishes the lecture. |

The bar also shows the number of slides, the number of words, and how long you have been capturing.

You can also click the JotDown toolbar icon at any time to see the capture status, open the **Dashboard**, or click **End Capture**.

### After the lecture

1. Click **End Capture**.
2. Choose one:
   - **Save & Review** — saves the lecture and opens it in the dashboard.
   - **Keep Capturing** — goes back to the lecture.
   - **Discard Capture** — deletes this capture for good.
3. The lecture opens in the dashboard, and the local AI starts polishing the notes automatically. (The first time, the AI model downloads — see [AI models](#ai-models-downloaded-by-the-extension-not-by-npm).)
4. Look through each slide using the tabs:
   - **Raw Transcript** — The original Google Meet captions, with speaker names when available.
   - **AI Polished** — clean study notes. You can edit and format them.
   - **Notes & Bookmarks** — your quick notes and bookmarks for that slide.
   - **Listen Mode** — reads the notes or transcript aloud.
5. To run the AI again, use **Re-polish with Local AI** (this slide) or **Polish all slides** (whole lecture).

### The dashboard

Open it any time from the toolbar popup with the **Dashboard** button.

| Page | What you can do |
|---|---|
| **My Library** | See all saved lectures, organize them into folders, and search. |
| **Notes & Bookmarks** | See every note and bookmark you made, across all lectures. |
| **Shared Space** | Send a lecture to a classmate, or receive one. |
| **Settings** | Change how notes look, set default capture options, pick the AI model, export, back up, restore, or delete data. |

**Export a lecture:** open the lecture and choose **Export as Markdown** or **Export as PDF**.

**Back up your library:** Go to **Settings → Storage & Backup** and click **Create Backup**. The `jotdown-backup.json` file contains saved lectures, slide images, transcripts, notes, bookmarks, folders, and supported settings. To load it again, choose **Restore Backup**. Restoring replaces the library with the contents of the backup.

> Back up your library before removing the extension. Recorded tab audio is stored separately in Chrome and is excluded from the JSON backup.

> Your lectures are saved inside Chrome. If you remove the extension, they are deleted too — make a backup first.

**Share with a classmate (Shared Space):**

<p align="center">
  <img width="640" height="360" alt="JotDown Shared Space" src="https://github.com/user-attachments/assets/04528b1c-7ee1-4449-8f2f-49b4b0dcb297">
</p>

**To send a lecture with a passcode:**

1. Open **Shared Space → Send a Lecture** and choose a saved lecture.
2. Choose **Lecture + raw transcript only** or **Full lecture**.
3. Click **Generate Passcode** and give the six-digit code to your classmate.
4. Your classmate opens **Shared Space → Receive a Lecture**, enters the code, and clicks **Check passcode**.
5. After reviewing what’s included, they click **Save to My Library**.

Keep JotDown open on both devices until the transfer finishes.

**For lecture requests**, pair with your classmate using their pairing code, such as `JOT-5308`. Use **Pair another** to connect with more classmates.

**When a classmate asks you:**
1. Open **Shared Space → Send a Lecture** and select their pending request.
2. Choose what to share: **Lecture + raw transcript only** (keeps your personal and AI notes private), or **Full lecture**.
3. Click **Send lecture**, or **Decline request**.

The lecture is saved in the requester's **My Library** automatically, and the request moves to **Approved**. Both computers must be online with JotDown open while the lecture is sent.

---

## 3. What JotDown Does

| Feature | What it means for you |
|---|---|
| **Slide capture** | Detects slide changes and saves a new image when the slide settles. If nobody is presenting, it captures the meeting screen and splits the talk into 5-minute parts. |
| **Transcript** | Uses Google Meet’s live captions as the main transcript source. JotDown enables captions when needed and restores their previous setting when capture ends. |
| **Whisper Audio Backup** | Optional Whisper audio backup uses audio from the Meet tab to check the transcript on your device. |
| **Slide-linked notes** | Every slide is paired with what was said while it was on screen. |
| **In-call bar** | Pause, **Bookmark**, add **Notes**, open **Live Preview**, and **End Capture** without leaving Meet. You can drag the bar anywhere. |
| **AI-polished notes** | A small AI model on your device turns the transcript into study notes. The original transcript is always kept. |
| **My Library** | All saved lectures, with folders and search. |
| **Notes & Bookmarks** | Every quick note and bookmark you made, across all lectures. |
| **Export** | Save any lecture as **Markdown (.md)** or **PDF**. |
| **Listen Mode** | Have your notes or transcript read aloud. |
| **Shared Space** | Send selected lecture material to a paired classmate. |
| **Storage & Backup** | Export or restore your lecture library and supported settings using a JSON file. Recorded tab audio is stored separately. |
---

## 4. Technology Stack

| Layer | Technology |
|---|---|
| Browser Extension | Chrome Extension Manifest V3 |
| Web Application | React 19, TypeScript 5 |
| Build Tool | Vite 8 (multi-page build: dashboard, popup, offscreen page) |
| Styling | Tailwind CSS 4, custom design tokens |
| Icons | Lucide React, Radix Icons |
| On-Device AI | Transformers.js (`@huggingface/transformers`) with ONNX Runtime Web — WebGPU, with WASM fallback |
| Speech to Text | Google Meet live captions (primary); optional Whisper audio backup using `whisper-base`, with `whisper-tiny` as fallback |
| Note Polishing | Qwen2.5-0.5B-Instruct (default) or SmolLM2-360M-Instruct |
| Peer-to-Peer Sharing | PeerJS (WebRTC) |
| In-Page UI | Shadow DOM (keeps JotDown's styles separate from Google Meet) |
| Storage | IndexedDB (`jotdown-db`) |
| Testing | Node.js `assert` (core tests), Playwright (browser tests) |
| Architecture | Hexagonal Architecture (Ports and Adapters) |
| Code Formatting | oxfmt |

---

## 5. Architecture Overview

JotDown uses **Hexagonal Architecture (Ports and Adapters)**. The TypeScript core defines the rules for lecture capture, annotations, library management, backups, and sharing. React and Chrome message handlers invoke application use cases. Adapters connect those use cases to IndexedDB, Chrome APIs, local AI workers, browser export, and PeerJS.

| Location | Responsibility |
|---|---|
| `src/core/domain/` | Domain models and rules |
| `src/core/usecases/` | Application workflows |
| `src/core/ports/` | Interfaces for external services and storage |
| `src/adapters/driven/` | Browser, storage, AI, and peer-transfer implementations |
| `src/composition/` | Wiring between use cases and adapters |
| `public/background.js` and `public/background/capture-adapter.js` | Chrome message handling and live capture integration |

```mermaid
flowchart LR
    UI["React UI and Chrome message handlers"] --> UC["Application use cases"]
    UC --> Domain["Domain rules"]
    UC --> Ports["Core ports"]
    Adapters["Infrastructure adapters"] -->|Implement| Ports
```
For example, when Chrome receives a caption, the service worker calls `CaptureCaptionUseCase`. The use case checks the capture state, updates the lecture, and saves it through a port. The dashboard receives the update after the save succeeds.

Run the architecture checks and use-case tests with `npm run test:hexagonal`. To verify folder changes, Undo, and backup restore in Chromium, run `npm run build` followed by `npm run test:e2e -- --library`.

---

## 6. Dependencies

All of these are installed for you by `npm install`. You do not need to install them one by one. Versions below are the ones locked in `package-lock.json`.

> Tip: `npm ci` installs the exact versions from `package-lock.json`. Use it if you want everyone on the team to have the same setup.

### App dependencies (used by the extension)

| Package | Version | What it does |
|---|---|---|
| `react`, `react-dom` | 19.x | Builds the popup and the dashboard screens. |
| `@huggingface/transformers` | 4.3.x | Runs the AI models in the browser: Whisper (speech to text) and Qwen / SmolLM (note polishing). It also brings in `onnxruntime-web`, the engine that runs the models. |
| `peerjs` | 1.5.x | Connects two computers directly for **Shared Space**. |
| `lucide-react` | 1.x | Icons. |
| `@radix-ui/react-icons` | 1.3.x | Extra icons. |

### Developer dependencies (used only to build and test)

| Package | Version | What it does |
|---|---|---|
| `vite` | 8.x | Builds the extension into the `dist/` folder and runs the dev server. |
| `@vitejs/plugin-react` | 6.x | Lets Vite handle React code. |
| `tailwindcss`, `@tailwindcss/vite` | 4.x | Styling. |
| `typescript` | 5.x | Type checking for the `.ts` / `.tsx` files. |
| `@types/node`, `@types/react`, `@types/react-dom` | — | Type information for TypeScript. |
| `playwright-core` | 1.65.x | Controls a test browser for the end-to-end tests. |
| `oxfmt` | 0.76.x | Code formatter (`npm run format`). |

### AI models (downloaded by the extension, not by npm)

These are **not** part of `npm install`. The extension downloads them from Hugging Face the **first time** they are needed, then keeps them saved in Chrome so later runs work offline.

| Model | Used for | When it downloads |
|---|---|---|
| `onnx-community/Qwen2.5-0.5B-Instruct` (default) | Polishing notes | First time the AI polishes a lecture |
| `HuggingFaceTB/SmolLM2-360M-Instruct` (optional) | Polishing notes (lighter) | Only if you pick it in **Settings** |
| `onnx-community/whisper-base` (falls back to `whisper-tiny`) | Turning tab audio into text | First time Whisper Audio Backup is used |

Each model is a few hundred MB, so the first download can take a few minutes. A newer graphics card makes the AI faster; without one, JotDown still works, just slower.

---

## 7. Commands and Testing

| Command | What it does |
|---|---|
| `npm install` | Installs all dependencies. |
| `npm run build` | Builds the extension into `dist/`. |
| `npm run dev` | Previews the dashboard at <http://localhost:8443>. |
| `npm run preview` | Serves the built `dist/` folder at <http://localhost:8443>. |
| `npm run format` | Formats the code with oxfmt. |
| `npm test` | Runs the core and hexagonal architecture test suites in Node.js. Run `npm run build` first so the tests can check the extension files in `dist/`. |
| `npm run test:e2e` | Tests the built extension in Chromium using a simulated Google Meet lecture. The simulation runs without a Google sign-in. |
| `npm run test:live` | Runs the same check on a real Google Meet call (needs a Google sign-in). |
| `npm run test:hexagonal` | Runs the architecture checks and use-case tests. |
| `npm run test:e2e -- --library` | Checks folder changes, Undo, and backup restore in Chromium (run `npm run build` first). |
| `npm run test:all` | Builds, then runs `npm test` and `npm run test:e2e`. |

**To check that the project works, run:**

```bash
npm run test:all
```

- **`npm test`** checks the core logic: the caption-quality filter, slide-change detection, the build output, the AI note cleanup, and the Shared Space wiring.
- **`npm run test:e2e`** loads the built extension in Chromium and opens a fake Google Meet page with slides, captions, and several speakers. It starts a capture, clicks **Save & Review**, and confirms that the slides and transcript reach the dashboard with no duplicates and no errors.
- The first `test:e2e` run downloads a test browser (about 150 MB). If it fails to download, run `npx playwright-core install chromium`.

---

## 8. Troubleshooting

| Problem | Fix |
|---|---|
| `npm run build` or `npm run dev` fails right away | Your Node version is too old. Run `node -v` and update to 22.12 or newer. |
| Chrome says **"Manifest file is missing or unreadable"** | You picked the wrong folder. Choose the `dist` folder, and make sure you ran `npm run build`. |
| Popup says **"Waiting for Google Meet"** | Open the Meet call tab and click the JotDown icon **from that tab**. |
| **Start Capture** is greyed out | Tick the permission box first, and make sure you are on a Meet tab. |
| No transcript is appearing | Leave Whisper Audio Backup on. If Meet captions are off or blocked, JotDown uses the tab's audio instead. |
| **"Open JotDown from the recorded Meet tab to connect audio"** | Go back to the Meet tab you are capturing, then click the JotDown icon and **Retry tab audio**. |
| My code changes don't show | Run `npm run build`, click reload on `chrome://extensions`, then refresh the Meet tab. |
| `npm run dev` says port 8443 is in use | Another program is using that port. Close it (or the other dev server) and try again. |
| AI polishing is very slow | Your computer's graphics card may not support the fast AI mode, so JotDown uses a slower mode. Try the smaller **SmolLM2-360M** model in Settings. |
| AI polishing fails the first time | The model needs the internet to download once. Check your connection, then click **Re-polish with Local AI**. |
| I reloaded the extension from a different folder and my lectures are gone | Chrome treats it as a new extension with empty storage. Load the original folder again, or restore from a backup. |
| Shared Space won't connect | Both people must be online with the JotDown dashboard open, and paired with each other's pairing code. |

---

## 9. Privacy and Internet Use

Lectures are stored on your device. Shared Space lets you send selected lecture material to a classmate.

**Stays on your computer:**
- Slides, transcripts, notes, bookmarks, and AI-polished notes (saved inside Chrome).
- AI processing — the models run in your browser, not on a server.
- JotDown does **not** record your microphone or camera.

**Needs the internet:**
- Downloading the AI models the first time (from Hugging Face).
- **Shared Space** — it uses the free PeerJS server and Google's STUN server to find your classmate's computer. The lecture itself is then sent directly between the two computers. Classmates you are connected with can see previews of your lectures.

**Permissions JotDown asks Chrome for** (from `public/manifest.json`):

| Permission | Why |
|---|---|
| `storage`, `unlimitedStorage` | Save lectures and slide images on your computer. |
| `tabs`, `activeTab`, `scripting` | Find the Meet tab and add the in-call bar. |
| `tabCapture`, `offscreen` | Listen to the tab's audio for Whisper Audio Backup. |
| Access to all sites | Lets the in-call bar and dashboard pages load. Capture itself only runs on Google Meet. |

---

## 10. Project Structure

```
jotdown/
├── public/                     # Copied into dist/ as-is
│   ├── manifest.json           # Chrome extension settings and permissions
│   ├── background.js           # Background service worker
│   ├── background/             # Worker helpers (capture adapter, captions, offscreen audio, Whisper)
│   ├── content.js              # In-call bar and capture logic in the Meet tab
│   ├── content/                # Caption reader, slide math, Meet prompt, styles
│   ├── db.js                   # IndexedDB helper
│   ├── icons/                  # Toolbar icons (16, 48, 128 px)
│   └── jot/                    # Mascot images
├── src/
│   ├── popup/                  # Toolbar popup (React)
│   ├── offscreen/              # Offscreen page for tab audio
│   ├── core/
│   │   ├── domain/             # Domain models and rules
│   │   ├── usecases/           # Application workflows
│   │   └── ports/              # Interfaces for external services and storage
│   ├── adapters/
│   │   └── driven/             # Browser, storage, AI, and peer-transfer implementations
│   ├── composition/            # Wiring between use cases and adapters
│   ├── ai/                     # Whisper and note-polishing workers
│   ├── db/                     # Database code for the dashboard
│   ├── p2p/                    # Shared Space (PeerJS)
│   ├── pages/                  # Dashboard pages (Library, Review, Settings…)
│   ├── components/             # Shared UI parts
│   ├── App.tsx                 # Dashboard app
│   └── main.tsx                # Dashboard entry point
├── scripts/
│   ├── test-core.mjs           # Core verification tests (npm test)
│   ├── test-hexagonal.mjs      # Hexagonal architecture checks (npm run test:hexagonal)
│   └── e2e-meet-workflow.mjs   # Browser tests (npm run test:e2e / test:live)
├── index.html                  # Dashboard page
├── popup.html                  # Popup page
├── offscreen.html              # Offscreen audio page
├── vite.config.ts              # Build settings
├── package.json                # Dependencies and commands
├── .mise.toml                  # Pins Node 22 (optional)
└── dist/                       # Built extension (created by npm run build, not in Git)
```

Files in `public/` are copied into `dist/` as they are (Vite does not process them). Everything in `src/` is built by Vite.

---

## 11. Known Limitations and Future Improvements

### Known Limitations

- **On-device AI accuracy with noisy or Taglish captions:** JotDown runs lightweight local models (`Qwen2.5-0.5B-Instruct` / `SmolLM2-360M-Instruct`) in the browser for privacy and zero server cost. When live captions mishear technical terms or mixed English–Tagalog (Taglish) speech, AI-polished notes can occasionally include generic phrasing or inaccurate details. JotDown always preserves the original **Raw Transcript** alongside **AI Polished** notes, and notes remain editable.
- **First-run download and local storage:** AI and Whisper models download on first use and are cached locally in Chrome alongside slide images and recorded audio, which can use several hundred MB to ~1 GB of browser storage. Devices without WebGPU support fall back to slower WASM processing.
- **Shared Space availability:** Peer-to-peer transfers require both the sender and receiver to remain online with JotDown open until the transfer finishes.

### Future Improvements

- **Stronger, more efficient local models:** Adopt higher-accuracy quantized WebGPU models as browser support matures to reduce hallucinations while keeping processing on-device.
- **More accurate Taglish speech-to-text:** Improve recognition of code-switched English/Filipino lectures and technical vocabulary so downstream notes stay grounded.
- **Lower local storage usage:** Add stronger slide compression and configurable audio cleanup to keep browser storage lighter across full semesters.

---

## 12. Academic Context

JotDown was developed for academic use in the Human-Computer Interaction (HCI) and Web Systems courses.
