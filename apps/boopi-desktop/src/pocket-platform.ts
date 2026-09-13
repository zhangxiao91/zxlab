import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
export interface PocketItem {
  id: string;
  name: string;
  kind: "file" | "text" | "link";
  createdAt: number;
  bytes: number;
  text: string | null;
}
export const native = isTauri();
// Browser preview uses its own local storage; it never pretends to copy native files.
const key = "boopi-pocket-preview-v1";
export async function listItems(): Promise<PocketItem[]> {
  return native
    ? invoke("pocket_list")
    : JSON.parse(localStorage.getItem(key) || "[]");
}
export async function storeItem(input: {
  path?: string;
  text?: string;
}): Promise<PocketItem> {
  if (native)
    return invoke("pocket_store", {
      path: input.path ?? null,
      text: input.text ?? null,
    });
  if (input.path) throw new Error("文件保存需要桌面版。");
  const text = input.text?.trim();
  if (!text) throw new Error("没有收到内容。");
  const item: PocketItem = {
    id: crypto.randomUUID(),
    name: text.slice(0, 80),
    kind: /^https?:\/\/\S+$/.test(text) ? "link" : "text",
    createdAt: Date.now(),
    bytes: new TextEncoder().encode(text).length,
    text,
  };
  localStorage.setItem(key, JSON.stringify([item, ...(await listItems())]));
  return item;
}
export async function itemAction(
  item: PocketItem,
  action: "copy" | "reveal" | "open",
) {
  if (native) return invoke("pocket_action", { id: item.id, action });
  if (action === "copy" && item.text)
    return navigator.clipboard.writeText(item.text);
  if (action === "open" && item.text && /^https?:\/\//.test(item.text)) {
    window.open(item.text, "_blank", "noopener,noreferrer");
    return;
  }
  throw new Error("在 Finder 中取回需要桌面版。");
}
let expansion = Promise.resolve();
export function expandPocket(expanded: boolean) {
  if (!native) return Promise.resolve();
  const next = expansion.then(() =>
    invoke<void>("set_pocket_expanded", { expanded }),
  );
  expansion = next.catch(() => {});
  return next;
}
export function listenForDrops(
  handler: Parameters<
    ReturnType<typeof getCurrentWebviewWindow>["onDragDropEvent"]
  >[0],
) {
  return getCurrentWebviewWindow().onDragDropEvent(handler);
}
export function dropText(data: Pick<DataTransfer, "getData">): string {
  const uri = data
    .getData("text/uri-list")
    .split(/\r?\n/)
    .find((line) => line.trim() && !line.startsWith("#"));
  return uri || data.getData("text/plain");
}

export function dragText(): Promise<string> {
  return invoke("pocket_drag_text");
}

export async function updateHitRegions() {
  if (!native) return;
  const regions = Array.from(
    document.querySelectorAll<HTMLElement>(
      ".pet-stage,.nose-target,.pocket-actions,.pocket-shelf,.pocket-feedback",
    ),
  ).map((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x, y, width, height };
  });
  await invoke("set_pocket_regions", { regions });
}
