import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import { loadSharedLanguageRule } from "./agents/instructions.js";
import { createChatNamer } from "./agents/chatName.js";
import { createModelTeamPlanner } from "./agents/modelTeamPlanner.js";
import { ChatAccess } from "./chats/access.js";
import {
  MemoryChatRepository,
  SupabaseChatRepository,
  type ChatRepository,
} from "./chats/repository.js";
import { requireUser, type KeyResolver } from "./auth.js";
import { loadConfig, type AppConfig } from "./config.js";
import { createServiceClient, type SupabaseClient } from "./db/client.js";
import {
  SupabaseAnalyticsRepository,
  type AnalyticsRepository,
} from "./db/analyticsRepository.js";
import { SupabaseTaskRepository } from "./db/supabaseRepository.js";
import {
  SupabaseUsageRepository,
  type UsageRepository,
} from "./db/usageRepository.js";
import { waitUntil } from "@vercel/functions";
import { SupabaseTaskEventStore } from "./db/taskEventStore.js";
import { TaskEventBus } from "./engine/events.js";
import { SharedTaskEventBus, VERCEL_LIMITS, type SharedRuns } from "./engine/sharedRuns.js";
import { ApprovalRunRegistry } from "./engine/runTask.js";
import { NodemailerBrevoSender } from "./email/emailSender.js";
import { analyticsRoutes } from "./routes/analytics.js";
import { agentsRoutes } from "./routes/agents.js";
import {
  approvalsRoutes,
  type ApprovalsDeps,
} from "./routes/approvals.js";
import { filesRoutes, type FilesDeps } from "./routes/files.js";
import { healthRoutes } from "./routes/health.js";
import {
  SupabaseMemoryRepository,
  type MemoryRepository,
} from "./memory/repository.js";
import {
  SupabaseMarketplaceRepository,
  type MarketplaceRepository,
} from "./marketplace/repository.js";
import { SupabaseAgentNotesRepository, withAgentNotes, type AgentNotesRepository } from "./memory/agentNotes.js";
import { memoryRoutes } from "./memory/routes.js";
import { marketplaceRoutes } from "./routes/marketplace.js";
import { meRoutes } from "./routes/me.js";
import { tasksRoutes, type TasksDeps } from "./routes/tasks.js";
import { usageRoutes } from "./routes/usage.js";
import { SupabaseFileStorage } from "./storage/fileStorage.js";
import { createUsageRecorder, type UsageRecorder } from "./usage/recorder.js";
import { SecretVault } from "./connectors/crypto.js";
import { PgConnector } from "./connectors/driver.js";
import { SupabaseConnectorRepository } from "./connectors/repository.js";
import { ConnectorService } from "./connectors/service.js";
import { BusinessStore } from "./business/store.js";
import { businessRoutes } from "./routes/business.js";
import type { BusinessDeps } from "./routes/businessDoor.js";
import { noticeRunRoute } from "./routes/businessNotices.js";
import { ring, type Push } from "./business/notices.js";
import { webPush } from "./business/push.js";
import { chatsRoutes } from "./routes/chats.js";
import { connectorsRoutes } from "./routes/connectors.js";
import { mcpConnectorsRoutes } from "./routes/mcpConnectors.js";
import { mcpAppsRoutes } from "./routes/mcpApps.js";
import { McpService } from "./mcp/service.js";
import { SupabaseMcpRepository } from "./mcp/repository.js";

export type BuildAppOptions = {
  config?: AppConfig;
  /** Injected by the tests so no network or real Supabase project is needed. */
  keyResolver?: KeyResolver;
  logger?: boolean;
  /**
   * Injected task dependencies (memory repository + test bus + test model).
   * When omitted, the Supabase-backed defaults are built lazily on first
   * task request so a missing SUPABASE_SERVICE_KEY only fails that request.
   */
  tasks?: TasksDeps;
  /**
   * Injected file-download dependencies (memory repository + fake storage).
   * Defaults to the task dependencies when they carry a file storage.
   */
  files?: FilesDeps;
  /**
   * Injected memory repository for tests. Defaults to the Supabase-backed
   * implementation built from the same service client as the task repository.
   */
  memory?: MemoryRepository;
  /**
   * Injected usage repository for tests. Defaults to the Supabase-backed
   * implementation built from the same service client as the task repository.
   */
  usage?: UsageRepository;
  analytics?: AnalyticsRepository;
  marketplace?: MarketplaceRepository;
  /** Injected share and lock storage for tests. */
  chats?: ChatRepository;
  /** Injected database connector service for tests (plan Part B). */
  connectors?: ConnectorService;
  /** Injected MCP servers for tests (specs/custom-mcp.md). */
  mcp?: McpService;
  /** Injected dYna Business store for tests (docs/dYna-Business-Workspace-Plan.md). */
  business?: BusinessStore;
  /** Injected file store and scripted model of the business chat for tests. */
  businessWork?: Pick<BusinessDeps, "model"> & { files: ReturnType<BusinessDeps["files"]>; push?: Push; pushKey?: string };
};

/** Usage rows are written on the side; the call must stay alive until they are saved. */
function keptAliveRecorder(recorder: UsageRecorder, shared: SharedRuns): UsageRecorder {
  const kept = (work: Promise<void>): Promise<void> => {
    shared.keepAlive(work);
    return work;
  };
  return {
    recordModel: (input) => kept(recorder.recordModel(input)),
    recordTool: (input) => kept(recorder.recordTool(input)),
  };
}

/** What the approvals route needs to act when the run of an approval is gone. */
function sharedApprovals(
  deps: Pick<TasksDeps, "shared" | "bus" | "emailSender" | "fileStorage">,
): Partial<ApprovalsDeps> {
  const { shared, bus } = deps;
  if (shared === undefined) return {};
  return {
    shared,
    emailSender: deps.emailSender,
    fileStorage: deps.fileStorage,
    ...(bus instanceof SharedTaskEventBus ? { drain: (taskId: string) => bus.drain(taskId) } : {}),
  };
}

/**
 * Builds the Fastify instance without listening, so tests can use
 * `app.inject()`. Every route is authenticated by default; a route opts out
 * with `config: { public: true }`.
 */
export async function buildApp(
  options: BuildAppOptions = {},
): Promise<FastifyInstance> {
  await loadSharedLanguageRule();
  const config = options.config ?? loadConfig();
  const app = Fastify({ logger: options.logger ?? true });

  app.decorateRequest("user", null);
  app.decorateRequest("signIn", null);

  await app.register(cors, {
    origin: config.corsOrigins,
    allowedHeaders: ["Authorization", "Content-Type"],
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  });

  const authenticate = requireUser({
    supabaseUrl: config.supabaseUrl,
    keyResolver: options.keyResolver,
  });

  app.addHook("preHandler", async (request, reply) => {
    if (request.routeOptions.config.public === true) return;
    await authenticate.call(app, request, reply);
  });

  await app.register(healthRoutes);
  await app.register(meRoutes);
  await app.register(agentsRoutes);

  // The (repo, bus, storage) triple is built once: fixed deps when injected
  // (tests), otherwise a factory that memoizes the Supabase-backed defaults.
  const registry = options.tasks?.approvalRegistry ?? new ApprovalRunRegistry();
  const injectedRecorder =
    options.usage === undefined ? undefined : createUsageRecorder(options.usage);
  const injectedTasks: TasksDeps | undefined =
    options.tasks === undefined
      ? undefined
      : {
          ...options.tasks,
          approvalRegistry: options.tasks.approvalRegistry ?? registry,
          ...(options.tasks.connectors === undefined && options.connectors !== undefined
            ? { connectors: options.connectors }
            : {}),
          ...(options.tasks.mcp === undefined && options.mcp !== undefined ? { mcp: options.mcp } : {}),
          ...(options.tasks.usageRecorder === undefined &&
          injectedRecorder !== undefined
            ? { usageRecorder: injectedRecorder }
            : {}),
        };
  const injectedFiles: FilesDeps | undefined =
    options.files ??
    (injectedTasks?.fileStorage === undefined
      ? undefined
      : { repo: injectedTasks.repo, storage: injectedTasks.fileStorage });

  type RuntimeDeps = {
    client: SupabaseClient;
    repo: TasksDeps["repo"];
    bus: TaskEventBus;
    storage: SupabaseFileStorage;
    memory: MemoryRepository;
    agentNotes: AgentNotesRepository;
    usage: UsageRepository;
    analytics: AnalyticsRepository;
    marketplace: MarketplaceRepository;
    connectors: ConnectorService;
    mcp: McpService;
    chats: ChatRepository;
    business: BusinessStore;
    emailSender: NodemailerBrevoSender;
    usageRecorder: UsageRecorder;
    shared?: SharedRuns;
  };
  let runtime: RuntimeDeps | undefined;
  const defaults = (): RuntimeDeps => {
    if (runtime === undefined) {
      const client = createServiceClient(config);
      const usage = new SupabaseUsageRepository(client);
      const recorder = createUsageRecorder(usage);
      const shared: SharedRuns | undefined =
        config.vercel === true
          ? { store: new SupabaseTaskEventStore(client), keepAlive: waitUntil, ...VERCEL_LIMITS }
          : undefined;
      void shared?.store.prune().catch(() => undefined);
      let opened: SecretVault | undefined;
      const vault = (): SecretVault => (opened ??= SecretVault.fromEnv(config.dbConnectorKey));
      runtime = {
        client,
        repo: new SupabaseTaskRepository(client),
        bus: shared === undefined ? new TaskEventBus() : new SharedTaskEventBus(shared.store),
        emailSender: new NodemailerBrevoSender({
          login: config.brevoSmtpLogin,
          key: config.brevoSmtpKey,
          fromAddress: config.emailFromAddress,
        }),
        usageRecorder: shared === undefined ? recorder : keptAliveRecorder(recorder, shared),
        ...(shared === undefined ? {} : { shared }),
        storage: new SupabaseFileStorage(
          client,
          config.storageBucket ?? "task-outputs",
        ),
        memory: new SupabaseMemoryRepository(client),
        agentNotes: new SupabaseAgentNotesRepository(client),
        usage,
        analytics: new SupabaseAnalyticsRepository(client),
        marketplace: new SupabaseMarketplaceRepository(client),
        chats: new SupabaseChatRepository(client),
        business: new BusinessStore(client),
        mcp: options.mcp ?? new McpService({ repo: new SupabaseMcpRepository(client), vault }),
        connectors:
          options.connectors ??
          new ConnectorService({
            repo: new SupabaseConnectorRepository(client),
            connector: new PgConnector(),
            vault,
          }),
      };
    }
    return runtime;
  };

  // Every route that reads a chat asks this first. Test data brings its own.
  const injectedChats =
    options.chats ??
    ([options.tasks, options.files, options.usage, options.analytics].some((item) => item !== undefined)
      ? new MemoryChatRepository()
      : undefined);
  app.decorate(
    "chatAccess",
    new ChatAccess(
      () => injectedChats ?? defaults().chats,
      () => injectedTasks?.repo ?? defaults().repo,
    ),
  );
  await app.register(chatsRoutes);

  const defaultTeamPlanner =
    config.enableTeamEngine === true
      ? await createModelTeamPlanner({
          modelName: config.openaiModel,
          maxTurns: config.engineMaxTurns,
        })
      : undefined;

  const chatNamer = createChatNamer({ modelName: config.openaiModel });
  let defaultTasks: TasksDeps | undefined;
  await app.register(tasksRoutes, {
    deps: injectedTasks ?? (() => {
      const deps = defaults();
      defaultTasks ??= {
        repo: deps.repo,
        bus: deps.bus,
        fileStorage: deps.storage,
        memory: { memory: deps.memory, client: deps.client },
        agentNotes: deps.agentNotes,
        suggestions: { memory: deps.memory },
        usageRecorder: deps.usageRecorder,
        modelName: config.openaiModel,
        maxTurns: config.engineMaxTurns,
        enableTeamEngine: config.enableTeamEngine === true,
        chatNamer,
        subtaskTimeoutMs: config.subtaskTimeoutMs,
        ...(defaultTeamPlanner === undefined ? {} : { teamPlanner: defaultTeamPlanner }),
        marketplace: options.marketplace ?? deps.marketplace,
        marketplaceEnabled: config.marketplaceEnabled === true,
        tavilyApiKey: config.tavilyApiKey,
        emailSender: deps.emailSender,
        approvalRegistry: registry,
        connectors: deps.connectors,
        mcp: deps.mcp,
        ...(deps.shared === undefined ? {} : { shared: deps.shared }),
      };
      return defaultTasks;
    }),
  });

  let defaultUsage: UsageRepository | undefined;
  await app.register(usageRoutes, {
    deps: options.usage ?? (() => {
      const deps = defaults();
      defaultUsage ??= deps.usage;
      return defaultUsage;
    }),
  });

  const injectedApprovalDeps: ApprovalsDeps | undefined =
    injectedTasks === undefined
      ? undefined
      : {
          repo: injectedTasks.repo,
          bus: injectedTasks.bus,
          registry: injectedTasks.approvalRegistry ?? registry,
          ...(injectedTasks.connectors === undefined ? {} : { connectors: injectedTasks.connectors }),
          ...(injectedTasks.mcp === undefined ? {} : { mcp: injectedTasks.mcp }),
          ...sharedApprovals(injectedTasks),
        };
  let defaultAnalytics: AnalyticsRepository | undefined;
  await app.register(analyticsRoutes, {
    deps: options.analytics ?? (() => {
      const deps = defaults();
      defaultAnalytics ??= deps.analytics;
      return defaultAnalytics;
    }),
  });

  let defaultApprovals: ApprovalsDeps | undefined;
  await app.register(approvalsRoutes, {
    deps: injectedApprovalDeps ?? (() => {
      const deps = defaults();
      defaultApprovals ??= {
        repo: deps.repo,
        bus: deps.bus,
        registry,
        connectors: deps.connectors,
        mcp: deps.mcp,
        ...sharedApprovals({ ...deps, fileStorage: deps.storage }),
      };
      return defaultApprovals;
    }),
  });

  let defaultFiles: FilesDeps | undefined;
  await app.register(filesRoutes, {
    deps: injectedFiles ?? (() => {
      const deps = defaults();
      defaultFiles ??= { repo: deps.repo, storage: deps.storage };
      return defaultFiles;
    }),
  });

  let defaultMarketplace: MarketplaceRepository | undefined;
  await app.register(marketplaceRoutes, {
    enabled: config.marketplaceEnabled === true,
    deps: options.marketplace === undefined ? () => {
      const deps = defaults();
      defaultMarketplace ??= deps.marketplace;
      return { repo: defaultMarketplace };
    } : { repo: options.marketplace },
  });

  await app.register(connectorsRoutes, {
    deps:
      options.connectors !== undefined
        ? { service: options.connectors }
        : () => ({ service: defaults().connectors }),
  });

  await app.register(mcpConnectorsRoutes, {
    deps: () => ({ service: options.mcp ?? defaults().mcp, origins: config.corsOrigins }),
  });

  await app.register(mcpAppsRoutes, {
    deps: () => ({ service: options.mcp ?? defaults().mcp, repo: injectedTasks?.repo ?? defaults().repo }),
  });

  const businessStore = () => options.business ?? defaults().business;
  const push = options.businessWork?.push ?? (config.push === undefined ? null
    : webPush({ ...config.push, contact: config.corsOrigins.find((origin) => origin.startsWith("https://")) ?? "https://dyna-ai.vercel.app" }));
  const ringNow = async () => {
    if (push === null) return;
    try {
      await ring(businessStore(), push);
    } catch (error) {
      app.log.error({ reason: error instanceof Error ? error.message : "unknown" }, "sending notifications failed");
    }
  };
  await app.register(noticeRunRoute, { deps: { ring: ringNow } });
  await app.register(businessRoutes, {
    deps: {
      store: businessStore,
      push,
      pushKey: options.businessWork?.pushKey ?? config.push?.publicKey ?? null,
      ring: ringNow,
      files: () => options.businessWork?.files ?? defaults().storage,
      model: options.businessWork?.model ?? config.openaiModel,
      keepAlive: (work) => (options.business === undefined ? defaults().shared?.keepAlive(work) : undefined),
    },
  });

  let defaultMemory: MemoryRepository | undefined;
  await app.register(memoryRoutes, {
    deps: options.memory === undefined ? () => {
      const deps = defaults();
      defaultMemory ??= withAgentNotes(deps.memory, deps.agentNotes);
      return { repo: defaultMemory };
    } : { repo: options.memory },
  });

  return app;
}
