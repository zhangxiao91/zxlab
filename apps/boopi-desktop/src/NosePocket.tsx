import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import gsap from "gsap";
import {
  updateHitRegions,
  dragText,
  dropText,
  expandPocket,
  itemAction,
  listItems,
  listenForDrops,
  native,
  storeItem,
  type PocketItem,
} from "./pocket-platform";
import "./nose-pocket.css";

type Phase = "default" | "loading" | "success" | "error";
export default function NosePocket({
  onActive,
}: {
  onActive: (active: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState<"all" | "recent" | "search" | null>(null);
  const [items, setItems] = useState<PocketItem[]>([]);
  const [query, setQuery] = useState("");
  const [phase, setPhase] = useState<Phase>("default");
  const [message, setMessage] = useState("");
  const [receiving, setReceiving] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const nose = useRef<HTMLButtonElement>(null);
  const shelf = useRef<HTMLElement>(null);
  const openRef = useRef(false);
  const busy = useRef(false);
  const pinned = useRef(false);
  const hovering = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const report = useCallback((error: unknown) => {
    setPhase("error");
    setMessage(String(error instanceof Error ? error.message : error));
  }, []);
  const refresh = useCallback(async () => {
    setItems(await listItems());
  }, []);
  const reveal = useCallback(async () => {
    clearTimeout(timer.current);
    clearTimeout(hideTimer.current);
    if (openRef.current || busy.current) return;
    openRef.current = true;
    try {
      await expandPocket(true);
      setOpen(true);
      onActive(true);
      await refresh();
    } catch (error) {
      openRef.current = false;
      setOpen(false);
      onActive(false);
      void expandPocket(false);
      report(error);
    }
  }, [onActive, refresh, report]);
  const close = useCallback(async () => {
    clearTimeout(timer.current);
    clearTimeout(hideTimer.current);
    if (busy.current) return;
    pinned.current = false;
    setPanel(null);
    if (root.current && openRef.current && !reduced)
      await gsap.to(root.current.querySelectorAll(".glass-action"), {
        opacity: 0,
        scale: 0.3,
        y: 65,
        duration: 0.18,
        ease: "power2.in",
      });
    setOpen(false);
    openRef.current = false;
    onActive(false);
    try {
      await expandPocket(false);
    } catch (error) {
      report(error);
    }
  }, [onActive, reduced, report]);

  const receive = useCallback(
    async (inputs: Array<{ path?: string; text?: string }>) => {
      if (busy.current) return;
      busy.current = true;
      clearTimeout(timer.current);
      clearTimeout(hideTimer.current);
      setReceiving(false);
      setPanel(null);
      setPhase("loading");
      setMessage("正在收好…");
      onActive(true);
      let saved = 0;
      const failures: string[] = [];
      try {
        for (const input of inputs) {
          try {
            await storeItem(input);
            saved++;
          } catch (error) {
            failures.push(String(error));
          }
        }
        await refresh();
        if (failures.length) {
          setPhase("error");
          setMessage(`${saved ? `已收好 ${saved} 项；` : ""}${failures[0]}`);
        } else {
          setPhase("success");
          setMessage(`收好了，${saved} 项。轻点鼻子取回。`);
          if (nose.current)
            gsap.fromTo(
              nose.current,
              { scale: 1.3 },
              {
                scale: 1,
                duration: reduced ? 0 : 0.6,
                ease: "elastic.out(1, 0.45)",
              },
            );
        }
      } catch (error) {
        report(error);
      } finally {
        busy.current = false;
        onActive(openRef.current);
      }
    },
    [onActive, reduced, refresh, report],
  );

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void refresh().catch(report);
    if (native)
      void listenForDrops(({ payload }) => {
        if (payload.type === "leave") {
          setReceiving(false);
          onActive(openRef.current || busy.current);
          return;
        }
        if (
          payload.type === "enter" ||
          payload.type === "over" ||
          payload.type === "drop"
        ) {
          const rect = nose.current?.getBoundingClientRect();
          const x = payload.position.x;
          const y = payload.position.y;
          const inside =
            !!rect &&
            x >= rect.left - 14 &&
            x <= rect.right + 14 &&
            y >= rect.top - 14 &&
            y <= rect.bottom + 14;
          setReceiving(inside);
          onActive(inside || openRef.current || busy.current);
          if (payload.type === "drop") {
            setReceiving(false);
            if (inside) {
              if (payload.paths.length)
                void receive(payload.paths.map((path) => ({ path })));
              else
                void dragText()
                  .then((text) => receive([{ text }]))
                  .catch(report);
            }
          }
        }
      })
        .then((cleanup) => {
          if (disposed) cleanup();
          else unlisten = cleanup;
        })
        .catch(report);
    return () => {
      disposed = true;
      unlisten?.();
      clearTimeout(timer.current);
      clearTimeout(hideTimer.current);
    };
  }, [onActive, receive, refresh, report]);

  useEffect(() => {
    const update = () => {
      void updateHitRegions().catch(report);
    };
    const frame = requestAnimationFrame(update);
    window.addEventListener("resize", update);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", update);
    };
  }, [open, panel, message, report]);

  useLayoutEffect(() => {
    if (!open || !root.current) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        ".glass-action",
        {
          opacity: 0,
          scale: 0.28,
          x: (_index: number, element: HTMLElement) =>
            root.current!.getBoundingClientRect().x -
            (element.getBoundingClientRect().left + element.offsetWidth / 2),
          y: (_index: number, element: HTMLElement) =>
            root.current!.getBoundingClientRect().y -
            20 -
            (element.getBoundingClientRect().top + element.offsetHeight / 2),
        },
        {
          opacity: 1,
          scale: 1,
          x: 0,
          y: 0,
          duration: reduced ? 0 : 0.65,
          stagger: reduced ? 0 : 0.045,
          ease: "back.out(1.6)",
        },
      );
    }, root);
    return () => ctx.revert();
  }, [open, reduced]);
  useEffect(() => {
    if (panel) {
      const target = shelf.current?.querySelector<HTMLElement>(
        panel === "search" ? "input" : "button",
      );
      target?.focus();
    }
  }, [panel]);
  const act = async (item: PocketItem, action: "copy" | "open" | "reveal") => {
    try {
      await itemAction(item, action);
      setPhase("success");
      setMessage(
        action === "copy"
          ? "已复制。"
          : action === "open"
            ? "已打开链接。"
            : "已在 Finder 中显示。",
      );
    } catch (error) {
      report(error);
    }
  };
  const visible = (panel === "recent" ? items.slice(0, 1) : items).filter(
    (item) =>
      `${item.name} ${item.text || ""}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  return (
    <div
      ref={root}
      className="nose-pocket"
      data-open={open}
      data-phase={phase}
      data-receiving={receiving}
      onPointerEnter={() => {
        hovering.current = true;
        clearTimeout(hideTimer.current);
      }}
      onPointerLeave={() => {
        hovering.current = false;
        if (
          !pinned.current &&
          !panel &&
          !root.current?.contains(document.activeElement)
        )
          hideTimer.current = setTimeout(() => void close(), 650);
      }}
      onBlur={(event) => {
        if (
          !event.currentTarget.contains(event.relatedTarget as Node) &&
          !pinned.current &&
          !panel &&
          !hovering.current
        )
          hideTimer.current = setTimeout(() => void close(), 650);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          void close();
          nose.current?.focus();
        }
      }}
    >
      <button
        ref={nose}
        className="nose-target"
        aria-label="Boopi 鼻子：拖入收藏，点按取回"
        aria-expanded={open}
        aria-controls="pocket-actions"
        aria-describedby={message ? "pocket-feedback" : undefined}
        disabled={phase === "loading"}
        onPointerEnter={() => {
          if (!busy.current && !receiving)
            timer.current = setTimeout(() => void reveal(), 320);
        }}
        onPointerLeave={() => clearTimeout(timer.current)}
        onClick={() => {
          if (open && pinned.current) void close();
          else {
            pinned.current = true;
            void reveal();
          }
        }}
        onDragOver={(event) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
          clearTimeout(timer.current);
          setReceiving(true);
          onActive(true);
        }}
        onDragLeave={() => {
          setReceiving(false);
          onActive(openRef.current);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setReceiving(false);
          const text = dropText(event.dataTransfer);
          if (text) void receive([{ text }]);
          else if (!native)
            report("文件拖入请使用桌面版；这里可以预览文字和链接收藏。");
        }}
      >
        <span className="nose-glint" aria-hidden="true" />
      </button>
      {(receiving || phase === "loading") && (
        <span className="inhale-hint">
          {receiving ? "松手，交给我" : "正在收好…"}
        </span>
      )}
      {open && !receiving && (
        <div
          id="pocket-actions"
          className="pocket-actions"
          role="group"
          aria-label="收藏快捷操作"
        >
          <button
            className="glass-action"
            onClick={() => {
              setQuery("");
              setPanel("recent");
            }}
          >
            <span aria-hidden="true">↶</span>最近
          </button>
          <button
            className="glass-action"
            onClick={() => {
              setQuery("");
              setPanel("all");
            }}
          >
            <span aria-hidden="true">▤</span>收藏<small>{items.length}</small>
          </button>
          <button
            className="glass-action"
            onClick={() => {
              setQuery("");
              setPanel("search");
            }}
          >
            <span aria-hidden="true">⌕</span>搜索
          </button>
        </div>
      )}
      {panel && (
        <section ref={shelf} className="pocket-shelf" aria-label="鼻子里的收藏">
          <header>
            <div>
              <h1>{panel === "recent" ? "刚刚收好的" : "鼻子里有什么"}</h1>
              <p>{items.length} 项，保存在这台 Mac</p>
            </div>
            <button
              className="shelf-close"
              aria-label="关闭收藏"
              onClick={() => {
                setPanel(null);
                nose.current?.focus();
              }}
            >
              ×
            </button>
          </header>
          {panel === "search" && (
            <label className="pocket-search">
              找点什么
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="名称、文字或链接"
              />
            </label>
          )}
          <div className="pocket-items">
            {visible.length ? (
              visible.map((item) => (
                <article key={item.id} className="pocket-item">
                  <span className="item-kind">
                    {item.kind === "file"
                      ? "文件"
                      : item.kind === "link"
                        ? "链接"
                        : "文字"}
                  </span>
                  <h2 title={item.name}>{item.name}</h2>
                  <time dateTime={new Date(item.createdAt).toISOString()}>
                    {new Date(item.createdAt).toLocaleString("zh-CN", {
                      month: "short",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </time>
                  <div className="item-actions">
                    {item.kind !== "file" && (
                      <button onClick={() => void act(item, "copy")}>
                        复制
                      </button>
                    )}
                    {item.kind === "link" && (
                      <button onClick={() => void act(item, "open")}>
                        打开链接
                      </button>
                    )}
                    {native && (
                      <button onClick={() => void act(item, "reveal")}>
                        在 Finder 中取回
                      </button>
                    )}
                  </div>
                </article>
              ))
            ) : (
              <div className="pocket-empty">
                <p>
                  {query ? "还没找到这件东西。" : "还空着，鼻子已经准备好了。"}
                </p>
                <span>
                  {query ? "换个词找找。" : "把文件、文字或链接拖到鼻子上。"}
                </span>
              </div>
            )}
          </div>
        </section>
      )}
      {message && (
        <div id="pocket-feedback" className="pocket-feedback" role="status">
          {message}
        </div>
      )}
    </div>
  );
}
