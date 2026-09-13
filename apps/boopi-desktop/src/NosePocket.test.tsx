// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import NosePocket from "./NosePocket";
const api = vi.hoisted(() => ({
  listItems: vi.fn(),
  storeItem: vi.fn(),
  itemAction: vi.fn(),
  expandPocket: vi.fn(),
}));
vi.mock("./pocket-platform", () => ({
  ...api,
  updateHitRegions: async () => {},
  native: false,
  dropText: (data: DataTransfer) => data.getData("text/plain"),
}));
vi.mock("gsap", () => ({
  default: {
    context: (fn: () => void) => {
      fn();
      return { revert() {} };
    },
    fromTo: vi.fn(),
    to: vi.fn(() => Promise.resolve()),
  },
}));
let container: HTMLDivElement;
let root: Root;
const active = vi.fn();
beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  Object.defineProperty(window, "matchMedia", {
    value: () => ({ matches: true }),
    configurable: true,
  });
  api.listItems.mockResolvedValue([]);
  api.expandPocket.mockResolvedValue(undefined);
  api.itemAction.mockResolvedValue(undefined);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(<NosePocket onActive={active} />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.clearAllMocks();
});
async function click(text: string) {
  const button = Array.from(container.querySelectorAll("button")).find((b) =>
    b.textContent?.includes(text),
  );
  if (!button) throw new Error(`No button: ${text}`);
  await act(async () => button.click());
}
it("opens an empty pocket and closes with Escape", async () => {
  const nose = container.querySelector<HTMLButtonElement>(".nose-target")!;
  await act(async () => nose.click());
  expect(api.expandPocket).toHaveBeenLastCalledWith(true);
  await click("收藏");
  expect(container.textContent).toContain("还空着");
  await act(async () =>
    nose.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    ),
  );
  expect(api.expandPocket).toHaveBeenLastCalledWith(false);
  expect(container.querySelector(".pocket-shelf")).toBeNull();
});
it("does not acknowledge a drop until durable storage completes", async () => {
  let finish!: (value: unknown) => void;
  api.storeItem.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const event = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", {
    value: { getData: () => "a saved thought" },
  });
  await act(async () =>
    container.querySelector(".nose-target")!.dispatchEvent(event),
  );
  expect(container.textContent).toContain("正在收好");
  expect(container.textContent).not.toContain("收好了，");
  await act(async () => finish({}));
  expect(container.textContent).toContain("收好了，1 项");
});
it("keeps failure visible and does not claim a successful save", async () => {
  api.storeItem.mockRejectedValue(new Error("disk full"));
  const event = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", {
    value: { getData: () => "a thought" },
  });
  await act(async () =>
    container.querySelector(".nose-target")!.dispatchEvent(event),
  );
  expect(container.textContent).toContain("disk full");
  expect(container.textContent).not.toContain("收好了，");
});
it("retrieves the selected stored item instead of a displayed label", async () => {
  const item = {
    id: "123-1",
    name: "A thought",
    kind: "text",
    text: "full text",
    createdAt: 1,
    bytes: 9,
  };
  api.listItems.mockResolvedValue([item]);
  await act(async () =>
    container.querySelector<HTMLButtonElement>(".nose-target")!.click(),
  );
  await click("最近");
  await click("复制");
  expect(api.itemAction).toHaveBeenCalledWith(item, "copy");
});
