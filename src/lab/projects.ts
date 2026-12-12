import type { LabProject } from "./types";

export const labProjects: LabProject[] = [
  {
    slug: "boopi-cycling",
    title: "Boopi · 兜风去",
    description:
      "骑上小小的自行车，跟着 Boopi 出去兜风。双脚同步踩踏，车轮随速度转动，还可以按一下车铃。",
    status: "available",
    category: "Character Animation",
    cardLabels: ["Character Animation", "Interactive"],
    tags: ["Boopi", "SVG", "Animation"],
    featured: true,
    thumbnail: "/assets/lab/boopi-cycling-preview.svg",
    thumbnailAlt: "圆滚滚的 Boopi 骑着绿色自行车，身后是浅绿色圆形背景",
    href: "/lab/boopi-cycling/",
    customPage: true,
    deviceSupport: ["desktop", "touch", "keyboard", "pointer"],
  },
  {
    slug: "trading",
    title: "交易工作台",
    description:
      "个人交易工作台，需要登录后使用。",
    status: "beta",
    category: "Trading Workspace",
    cardLabels: ["持仓", "行情", "复盘"],
    tags: ["Ledger", "Market", "Evidence"],
    featured: true,
    href: "/lab/trading",
    customPage: true,
    deviceSupport: ["desktop", "touch", "keyboard", "pointer"],
  },
  {
    slug: "yuzi",
    title: "余字",
    description:
      "五回合生成式文字构筑游戏。从世界回应中剪下完整意群，以全文缺口为代价，把那封未寄出的信带到天亮以前。",
    status: "beta",
    category: "Narrative Game",
    cardLabels: ["Generative Game", "Five Turns"],
    tags: ["Narrative", "LLM", "Word Building"],
    featured: true,
    thumbnail: "/assets/lab/yuzi-preview.webp",
    thumbnailAlt: "黎明前的山谷与云层，用于表示余字的未寄出手稿",
    href: "/lab/yuzi",
    customPage: true,
    supportsFullscreen: true,
    minHeight: "46rem",
    deviceSupport: ["desktop", "touch", "keyboard", "pointer"],
    links: [
      {
        label: "GitHub repository",
        href: "https://github.com/zhangxiao91/yuzi",
        external: true,
      },
    ],
  },
  {
    slug: "stonks",
    title: "STONKS",
    description:
      "主要由室友设计的虚构市场策略游戏。需要桌面浏览器和键盘。",
    status: "wip",
    category: "Game Prototype",
    cardLabels: ["Game Prototype", "Desktop Only"],
    tags: ["Simulation", "Strategy", "Desktop Only"],
    featured: false,
    thumbnail: "/assets/lab/stonks-preview.svg",
    thumbnailAlt: "STONKS 虚构市场模拟界面预览",
    href: "/lab/stonks/",
    customPage: true,
    deviceSupport: ["desktop", "keyboard", "pointer"],
    links: [
      {
        label: "原始 GitHub 仓库",
        href: "https://github.com/zhangxiao91/STONKS-WIP-zx",
        external: true,
      },
    ],
  },
  {
    slug: "strudel",
    title: "Strudel Playground",
    description:
      "从一段 138 BPM 的 Trance 开始，改几行代码，听节奏怎么变。",
    status: "beta",
    category: "Live Coding",
    tags: ["Audio", "Strudel", "WebAudio"],
    featured: true,
    supportsFullscreen: true,
    minHeight: "46rem",
    deviceSupport: ["desktop", "touch", "keyboard", "pointer"],
    customPage: true,
    instructions: [
      "Click inside the Strudel editor before running the pattern so the browser can unlock audio.",
      "Use Control or Command plus Enter to run, and Control or Command plus period to stop.",
      "Leaving this page or resetting the template destroys the embedded player and stops its audio context.",
    ],
    links: [
      { label: "Strudel documentation", href: "https://strudel.cc/learn/", external: true },
    ],
  },
  {
    slug: "digital-starter",
    title: "准大学生数字技能启动包",
    description:
      "从整理电脑文件到第一次写代码，给准大学生的上手练习。",
    status: "beta",
    category: "Digital Literacy",
    tags: ["AI", "Markdown", "GitHub"],
    featured: false,
    customPage: true,
    deviceSupport: ["desktop", "touch", "keyboard", "pointer"],
  },
];

export function getLabProject(slug: string) {
  return labProjects.find((project) => project.slug === slug);
}

export function getLabProjectHref(project: LabProject) {
  return project.href ?? `/lab/${project.slug}`;
}
