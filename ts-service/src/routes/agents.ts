import type { FastifyPluginAsync } from "fastify";
import {
  agentTemplates,
  publicTemplate,
  type AgentTemplate,
} from "../agents/templates.js";

export const agentsRoutes: FastifyPluginAsync = async (app) => {
  app.get(
    "/agents/templates",
    async (): Promise<Array<ReturnType<typeof publicTemplate>>> =>
      agentTemplates.map((template: AgentTemplate) => publicTemplate(template)),
  );
};
