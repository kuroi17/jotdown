import { animateJot, jotMoods } from "./jot-motion";
import backButtonStyles from "./back-button.css?inline";
import mascotStyles from "./jot-mascot.css?inline";
import feedbackStyles from "./feedback.css?inline";

type AssetResolver = (path: string) => string;
type FeedbackMascotMood = "delete" | "thinking" | "success";

export type ConfirmationOptions = {
  title: string;
  summary?: { title: string; detail: string };
  description?: string | readonly string[];
  onConfirm?: () => void | Promise<void>;
  onClose?: (confirmed: boolean) => void;
  resolveAsset?: AssetResolver;
  mascotMood?: FeedbackMascotMood;
  acknowledgeOnly?: boolean;
  showCloseButton?: boolean;
  confirmLabel?: string;
  cancelLabel?: string;
  errorMessage?: string;
  alternative?: { label: string; onSelect: () => void; placement?: "below" };
};

export type Toast = {
  message: string;
  tone?: "success";
  action?: string;
  onAction?: () => void;
  onDismiss?: () => void;
};

const dialogs = new WeakMap<Node, HTMLDialogElement>();
const notices = new WeakMap<Node, HTMLDialogElement>();
const toasts = new WeakMap<Node, () => void>();
const resolveFromExtensionRoot: AssetResolver = (path) => `/${path}`;
const closeIcon = `
  <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">
    <path d="M5 5l10 10M15 5L5 15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
  </svg>`;

export function installFeedbackStyles(container: HTMLElement) {
  const root = container.getRootNode() as Document | ShadowRoot;
  if (root.querySelector("[data-jotdown-feedback-styles]")) return;
  const style = document.createElement("style");
  style.setAttribute("data-jotdown-feedback-styles", "");
  const shadow = root instanceof ShadowRoot;
  style.textContent = `${mascotStyles}\n${feedbackStyles}${shadow ? `\n${backButtonStyles}` : ""}`;
  (shadow ? root : root.head).append(style);
}

function mountJot(container: HTMLElement, mood: FeedbackMascotMood, resolveAsset = resolveFromExtensionRoot) {
  const mascot = document.createElement("span");
  mascot.className = "jot-mascot";
  mascot.dataset.mood = mood;
  mascot.setAttribute("aria-hidden", "true");
  mascot.innerHTML = `
    <img class="jot-mascot-shadow" alt="" draggable="false">
    <span class="jot-mascot-body">
      <span class="jot-mascot-halo"></span>
      <img data-bubble alt="" draggable="false">
      ${"lid" in jotMoods[mood] ? '<img data-eyes alt="" draggable="false">' : ""}
    </span>`;
  const shadow = mascot.querySelector<HTMLImageElement>(".jot-mascot-shadow")!;
  const body = mascot.querySelector<HTMLElement>(".jot-mascot-body")!;
  const eyes = body.querySelector<HTMLImageElement>("[data-eyes]");
  const asset = `jot/${jotMoods[mood].file}`;
  shadow.src = resolveAsset(`${asset}.shadow.webp`);
  body.querySelector<HTMLImageElement>("[data-bubble]")!.src = resolveAsset(`${asset}.bubble.webp`);
  if (eyes) eyes.src = resolveAsset(`${asset}.eyes.webp`);
  container.prepend(mascot);
  return animateJot(mood, { body, shadow, eyes, halo: body.querySelector<HTMLElement>(".jot-mascot-halo") });
}

export function showConfirmation(container: HTMLElement, options: ConfirmationOptions, destructive = false) {
  const root = container.getRootNode();
  const acknowledgeOnly = options.acknowledgeOnly === true;
  const openDialogs = acknowledgeOnly ? notices : dialogs;
  if (!container.isConnected || openDialogs.has(root)) return;
  installFeedbackStyles(container);

  const prefix = acknowledgeOnly ? "jotdown-notice" : "jotdown-confirm";
  const dialog = document.createElement("dialog");
  dialog.className = destructive ? "feedback-dialog delete-confirmation" : "feedback-dialog";
  if (acknowledgeOnly) dialog.classList.add("feedback-notice");
  dialog.setAttribute("aria-labelledby", `${prefix}-heading`);
  const paragraphs = typeof options.description === "string"
    ? [options.description].filter(Boolean)
    : options.description ?? [];
  const describedBy = [options.summary && `${prefix}-summary`, paragraphs.length > 0 && `${prefix}-description`].filter(Boolean);
  if (describedBy.length) dialog.setAttribute("aria-describedby", describedBy.join(" "));
  dialog.innerHTML = `
    <form class="feedback-dialog-body">
      ${options.showCloseButton ? `<button type="button" class="feedback-dialog-close" aria-label="Close dialog">${closeIcon}</button>` : ""}
      <h2 id="${prefix}-heading"></h2>
      ${options.summary ? `<div id="${prefix}-summary" class="feedback-dialog-summary"><strong></strong><span></span></div>` : ""}
      ${paragraphs.length ? `<div id="${prefix}-description"></div>` : ""}
      <p role="alert" hidden></p>
      <div class="feedback-dialog-actions">
        <button type="button">Cancel</button>
        <button type="submit" class="feedback-confirm">Confirm</button>
      </div>
    </form>`;

  const form = dialog.querySelector("form")!;
  const closeButton = form.querySelector<HTMLButtonElement>(".feedback-dialog-close");
  const cancel = form.querySelector<HTMLButtonElement>(".feedback-dialog-actions button[type=button]")!;
  const confirm = form.querySelector<HTMLButtonElement>("button[type=submit]")!;
  const alert = form.querySelector<HTMLElement>("[role=alert]")!;
  const focusButton = acknowledgeOnly ? confirm : cancel;
  form.querySelector("h2")!.textContent = options.title;
  if (options.summary) {
    const summary = form.querySelector(`#${prefix}-summary`)!;
    summary.querySelector("strong")!.textContent = options.summary.title;
    summary.querySelector("span")!.textContent = options.summary.detail;
  }
  const description = form.querySelector(`#${prefix}-description`);
  for (const text of paragraphs) {
    const paragraph = document.createElement("p");
    paragraph.textContent = text;
    description?.append(paragraph);
  }
  cancel.hidden = acknowledgeOnly;
  focusButton.autofocus = true;
  cancel.textContent = options.cancelLabel ?? "Cancel";
  confirm.textContent = options.confirmLabel ?? (destructive ? "Delete" : "Confirm");

  let pending = false;
  let alternative: HTMLButtonElement | undefined;
  if (options.alternative) {
    const { label, onSelect, placement } = options.alternative;
    alternative = document.createElement("button");
    alternative.type = "button";
    alternative.className = "feedback-dialog-alternative";
    alternative.textContent = label;
    alternative.onclick = () => {
      if (pending || !dialog.open) return;
      dispose();
      onSelect();
    };
    if (placement === "below") form.append(alternative);
    else form.insertBefore(alternative, form.querySelector(".feedback-dialog-actions"));
  }

  function dispose() {
    if (openDialogs.get(root) !== dialog) return;
    openDialogs.delete(root);
    animation?.dispose();
    dialog.close();
    dialog.remove();
  }

  function close(confirmed: boolean) {
    dispose();
    options.onClose?.(confirmed);
  }

  function tryCancel() {
    if (!pending && dialog.open) close(false);
  }

  cancel.onclick = tryCancel;
  if (closeButton) closeButton.onclick = tryCancel;
  dialog.oncancel = (event) => {
    event.preventDefault();
    tryCancel();
  };
  dialog.onkeydown = (event) => {
    if (event.key === "Escape" || event.key.startsWith("Arrow")) event.stopPropagation();
  };
  dialog.onclick = (event) => {
    if (event.target === dialog) tryCancel();
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (pending || !dialog.open) return;
    pending = true;
    cancel.disabled = confirm.disabled = true;
    if (closeButton) closeButton.disabled = true;
    if (alternative) alternative.disabled = true;
    form.setAttribute("aria-busy", "true");
    alert.hidden = true;

    try {
      await options.onConfirm?.();
    } catch {
      if (!dialog.open) return;
      cancel.disabled = confirm.disabled = false;
      if (closeButton) closeButton.disabled = false;
      if (alternative) alternative.disabled = false;
      pending = false;
      form.removeAttribute("aria-busy");
      alert.textContent = options.errorMessage ?? "Could not complete this action. Try again.";
      alert.hidden = false;
      focusButton.focus();
      return;
    }
    close(true);
  };

  container.append(dialog);
  dialog.showModal();
  openDialogs.set(root, dialog);
  const mascotMood = destructive ? "delete" : options.mascotMood;
  const animation = mascotMood ? mountJot(form, mascotMood, options.resolveAsset) : undefined;
  return dispose;
}

export function showToast(
  container: HTMLElement,
  options: Toast & { onClose?: () => void; resolveAsset?: AssetResolver },
) {
  if (!container.isConnected) return;
  const root = container.getRootNode();
  toasts.get(root)?.();
  installFeedbackStyles(container);

  const toast = document.createElement("div");
  toast.className = options.tone === "success" ? "toast toast-success" : "toast";
  toast.setAttribute("role", "status");
  toast.innerHTML = `
    <span class="toast-message"></span>
    <button type="button" class="toast-close" aria-label="Dismiss notification">
      ${closeIcon}
    </button>`;
  toast.querySelector(".toast-message")!.textContent = options.message;
  const close = toast.querySelector<HTMLButtonElement>(".toast-close")!;
  close.onclick = dismiss;
  if (options.action) {
    const action = document.createElement("button");
    action.type = "button";
    action.className = "toast-action";
    action.textContent = options.action;
    action.onclick = () => {
      if (!removeToast()) return;
      options.onClose?.();
      options.onAction?.();
    };
    toast.insertBefore(action, close);
  }
  const activeFormDialog = (root as Document | ShadowRoot).querySelector("dialog:modal:not(.feedback-dialog)");
  (activeFormDialog ?? container).append(toast);

  const animation = options.tone === "success" ? mountJot(toast, "success", options.resolveAsset) : undefined;
  const timer = window.setTimeout(dismiss, 5000);
  toasts.set(root, dispose);

  function dispose() {
    if (removeToast()) options.onDismiss?.();
  }

  function removeToast() {
    if (toasts.get(root) !== dispose) return false;
    toasts.delete(root);
    window.clearTimeout(timer);
    animation?.dispose();
    toast.remove();
    return true;
  }

  function dismiss() {
    if (!removeToast()) return;
    options.onClose?.();
    options.onDismiss?.();
  }

  return dispose;
}
