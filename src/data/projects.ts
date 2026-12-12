export const projects = [
  {
    title: "OilShield",
    slug: "oilshield",
    description: "油价涨了 20 美元，采购预算会多花多少？",
    overview: "油御是为 2026 年花旗金融创新应用大赛设计的油价风险管理平台。企业填入采购计划后，可以把同一组油价情景放进不同的对冲方案，比较最后要付的采购款。",
    tags: ["Hedging", "Simulation"],
    action: "试算采购成本",
    featured: true,
    visual: {
      cover: "/assets/projects/oil.svg",
      alt: "假设每桶锁价 80 美元，套保 60% 后，成本随现货价上涨得更慢",
      accent: "#d8ff73",
    },
  },
  {
    title: "Long-memo",
    slug: "long-memo",
    description: "两个月都是 669 个聊天，只读这一段会漏掉什么？",
    overview: "Long-memo 研究如何切分长文、找回相关段落，再交给语言模型。试读这篇笔记时，先搜一个数字，再把命中段落的下一段带上，看看答案有什么变化。",
    tags: ["Retrieval", "Context"],
    action: "试试段落检索",
    featured: true,
    visual: {
      cover: "/assets/projects/memo.svg",
      alt: "正文中两处 669 被标出，下一段也被纳入阅读范围",
      accent: "#bbcaff",
    },
  },
  {
    title: "ZXLab",
    slug: "zxlab",
    description: "一篇 Markdown 笔记，怎么长出三张交互图？",
    overview: "这个站用 Astro 生成页面，部署在 Cloudflare Pages。拿《5,232 个聊天框里，有多少个问题？》举例，文章、图表和原始资料各有去处。",
    tags: ["Astro", "Cloudflare"],
    action: "看文章怎么做",
    featured: true,
    visual: {
      cover: "/assets/notes/chat-archaeology.webp",
      alt: "数字考古文章中的开聊时间分布",
      accent: "#ffc98f",
    },
  },
] as const;

export type Project = (typeof projects)[number];
