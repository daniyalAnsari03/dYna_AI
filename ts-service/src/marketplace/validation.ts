import { z } from "zod";
import {
  isKnownTemplateKey,
  MARKETPLACE_TOOL_NAMES,
} from "../agents/templates.js";

export const MARKETPLACE_CATEGORIES = [
  "Business",
  "Finance",
  "Marketing",
  "Sales",
  "HR",
  "Support",
  "Development",
] as const;

export const MAX_CUSTOM_INSTRUCTIONS = 1000;

export const marketplaceKeySchema = z
  .string()
  .regex(/^mp_[a-z][a-z0-9_]*$/, "invalid marketplace key")
  .min(4)
  .max(64)
  .refine((key) => !isKnownTemplateKey(key), "key collides with a built-in key");

export const marketplaceCategorySchema = z.enum(MARKETPLACE_CATEGORIES);
export type MarketplaceCategory = z.infer<typeof marketplaceCategorySchema>;

export const catalogEntrySchema = z
  .object({
    key: marketplaceKeySchema,
    name: z.string().trim().min(1).max(80),
    category: marketplaceCategorySchema,
    description: z.string().trim().min(1).max(300),
    responsibilities: z.array(z.string().trim().min(1).max(200)).min(2).max(4),
    example_tasks: z.array(z.string().trim().min(1).max(200)).min(1).max(3),
    allowed_tools: z.array(z.enum(MARKETPLACE_TOOL_NAMES)).min(1).max(3),
    instructions: z.string().trim().min(1).max(8000),
    version: z.number().int().min(1).max(9999),
    is_active: z.boolean(),
  })
  .strict();

export type CatalogEntry = z.infer<typeof catalogEntrySchema>;

const customInstructionsSchema = z
  .union([z.string().trim().max(MAX_CUSTOM_INSTRUCTIONS), z.null()])
  .optional();

export const catalogQuerySchema = z
  .object({
    category: marketplaceCategorySchema.optional(),
    search: z.string().trim().max(200).optional(),
  })
  .strict();

export const keyParamsSchema = z.object({ key: z.string().min(1) }).strict();

export const installBodySchema = z
  .object({
    key: marketplaceKeySchema,
    custom_instructions: customInstructionsSchema,
  })
  .strict();

export const updateInstallBodySchema = z
  .object({
    enabled: z.boolean().optional(),
    custom_instructions: customInstructionsSchema,
  })
  .strict();

export function normalizedCustomInstructions(
  value: string | null | undefined,
): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}
