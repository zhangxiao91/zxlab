import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const notes = defineCollection({
	loader: glob({
		base: "./src/content/notes",
		pattern: "**/*.md",
	}),

	schema: z.object({
		title: z.string(),
		description: z.string().transform(text => text.replace(/(?<=。)\s+\\[\p{Script=Han}]+$/u, "")),
		publishedAt: z.coerce.date(),
		updatedAt: z.coerce.date().optional(),
		category: z.enum(["technical", "journal"]),
		tags: z.array(z.string()),
		draft: z.boolean().default(false),
		cover: z.union([z.string().url(), z.string().regex(/^\/[\p{Letter}\p{Number}%_./-]+$/u)]).optional(),
		coverAlt: z.string().optional(),
		accent: z.string().optional(),
	}),
});

const digitalStarterDocs = defineCollection({
	loader: glob({
		base: "./src/content/digital-starter",
		pattern: "**/*.md",
	}),

	schema: z.object({
		title: z.string(),
		description: z.string(),
		routeId: z.enum(["computer", "ai", "coding"]),
		status: z.literal("open"),
		updatedAt: z.coerce.date(),
		tags: z.array(z.string()).default([]),
	}),
});

export const collections = { notes, digitalStarterDocs };
